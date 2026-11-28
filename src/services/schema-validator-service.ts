import Ajv, { ErrorObject } from 'ajv'
import addFormats from 'ajv-formats'
import { ComponentsObject, SchemaObject } from '../types/openapi'
import { SchemaViolation } from '../types/testing'

/**
 * Validates live JSON response bodies against OpenAPI response schemas using Ajv.
 */
export class SchemaValidatorService {
  private createAjv(): Ajv {
    const ajv = new Ajv({
      allErrors: true,
      strict: false,
      validateFormats: true
    })
    addFormats(ajv)
    return ajv
  }

  private normalizeOpenApiSchema(schema: SchemaObject, seen = new WeakSet<object>()): Record<string, unknown> {
    if (seen.has(schema)) {
      return {}
    }
    seen.add(schema)

    const out: Record<string, unknown> = {}
    for (const [key, val] of Object.entries(schema)) {
      if (key === 'nullable') continue
      if (key === 'properties' && val && typeof val === 'object') {
        const props: Record<string, unknown> = {}
        for (const [propKey, propSchema] of Object.entries(val as Record<string, SchemaObject>)) {
          props[propKey] = this.normalizeOpenApiSchema(propSchema, seen)
        }
        out.properties = props
      } else if (key === 'items' && val && typeof val === 'object') {
        out.items = this.normalizeOpenApiSchema(val as SchemaObject, seen)
      } else if ((key === 'allOf' || key === 'oneOf' || key === 'anyOf') && Array.isArray(val)) {
        out[key] = val.map((item) => this.normalizeOpenApiSchema(item as SchemaObject, seen))
      } else {
        out[key] = val
      }
    }

    if (schema.nullable === true && typeof schema.type === 'string') {
      out.type = [schema.type, 'null']
    }
    return out
  }

  private buildNormalizedComponents(components?: ComponentsObject): Record<string, unknown> | undefined {
    if (!components?.schemas) return undefined
    const schemas: Record<string, unknown> = {}
    for (const [name, schema] of Object.entries(components.schemas)) {
      schemas[name] = this.normalizeOpenApiSchema(schema)
    }
    return { schemas }
  }

  public validateResponseBody(
    bodyText: string,
    schema: SchemaObject | undefined,
    components?: ComponentsObject
  ): SchemaViolation[] {
    if (!schema) {
      return []
    }

    let parsedBody: unknown
    try {
      parsedBody = JSON.parse(bodyText)
    } catch {
      return [
        {
          path: '$',
          expected: 'valid JSON body',
          actual: bodyText ? `non-JSON (${bodyText.slice(0, 60)})` : 'empty body'
        }
      ]
    }

    const ajv = this.createAjv()
    const normalizedRoot = this.normalizeOpenApiSchema(schema)
    const normalizedComponents = this.buildNormalizedComponents(components)
    if (normalizedComponents) {
      normalizedRoot.components = normalizedComponents
    }

    try {
      const validate = ajv.compile(normalizedRoot)
      const valid = validate(parsedBody)
      if (valid || !validate.errors) {
        return []
      }
      return this.formatErrors(validate.errors, parsedBody)
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : String(err)
      return [
        {
          path: '$',
          expected: 'compilable OpenAPI schema',
          actual: `schema validation error: ${msg}`
        }
      ]
    }
  }

  private formatErrors(errors: ErrorObject[], rootValue: unknown): SchemaViolation[] {
    return errors.slice(0, 15).map((err) => {
      const jsonPath = err.instancePath
        ? `$${err.instancePath.replace(/\//g, '.')}`
        : '$'
      const actualVal = this.resolvePathValue(rootValue, err.instancePath)
      const actualPreview = this.previewValue(actualVal)
      return {
        path: jsonPath,
        expected: err.message || err.keyword,
        actual: actualPreview
      }
    })
  }

  private resolvePathValue(root: unknown, pointer: string): unknown {
    if (!pointer) return root
    const parts = pointer.split('/').slice(1)
    let cur: unknown = root
    for (const part of parts) {
      if (cur === null || cur === undefined || typeof cur !== 'object') {
        return undefined
      }
      cur = (cur as Record<string, unknown>)[part]
    }
    return cur
  }

  private previewValue(val: unknown): string {
    if (val === undefined) return 'undefined'
    if (val === null) return 'null'
    const type = Array.isArray(val) ? 'array' : typeof val
    if (type === 'object' || type === 'array') return type
    const str = JSON.stringify(val)
    return str.length > 50 ? `${type} (${str.slice(0, 50)}...)` : `${type} (${str})`
  }
}

export const schemaValidatorService = new SchemaValidatorService()
