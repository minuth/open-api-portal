import { Context, Hono } from 'hono'
import { jsx } from 'hono/jsx'
import { localStorageProvider, memoryStorageProvider } from '../services/storage-instances'
import { shareService } from '../services/share-service'
import { AlertBox } from '../components/alert-box'
import { InvalidSpecError, SsrfBlockedError, StorageError } from '../types/errors'
import { logServerError } from '../utils/logger'
import { validateProxyTargetUrl } from '../utils/ssrf-guard'
import { UserRecord } from '../db/schema'

export const uploadApp = new Hono()

function resolveUploadMode(
  user: UserRecord | null | undefined,
  requestedMode: string
): { mode: 'save' | 'view' } | { errorResponse: Response } {
  let mode: 'save' | 'view' = requestedMode === 'view' ? 'view' : 'save'

  if (user?.id?.startsWith('ext_')) {
    const linkId = user.id.replace('ext_', '')
    const link = shareService.getSharedLinkById(linkId)
    if (!link || link.allowSandboxUpload !== 1) {
      return {
        errorResponse: new Response('Forbidden', { status: 403 })
      }
    }
    mode = 'view'
  } else if (user?.role === 'viewer') {
    if (mode === 'save') {
      return {
        errorResponse: new Response('ViewerSaveDenied', { status: 403 })
      }
    }
    mode = 'view'
  }

  if (mode === 'save' && user && user.role !== 'admin' && user.role !== 'editor') {
    return {
      errorResponse: new Response('RoleSaveDenied', { status: 403 })
    }
  }

  return { mode }
}

function renderPermissionError(c: Context, errFlag: Response) {
  if (errFlag.status === 403) {
    return c.html(
      <AlertBox
        title="Access Denied"
        message="You do not have permission to save specifications in this mode."
      />,
      403
    )
  }
  return c.html(<AlertBox title="Access Denied" message="Unauthorized upload request." />, 403)
}

async function persistAndRedirect(
  c: Context,
  user: UserRecord | null | undefined,
  mode: 'save' | 'view',
  filename: string,
  content: string
) {
  const doc =
    mode === 'view'
      ? await memoryStorageProvider.saveSpec(filename, content, user?.id)
      : await localStorageProvider.saveSpec(filename, content)

  if (user?.id?.startsWith('ext_')) {
    const linkId = user.id.replace('ext_', '')
    const link = shareService.getSharedLinkById(linkId)
    const shareSlug = link?.alias || link?.token || linkId
    c.header('HX-Redirect', `/shared/${shareSlug}?specId=${encodeURIComponent(doc.id)}`)
    return c.text('Upload Successful')
  }

  c.header('HX-Redirect', `/specs/${encodeURIComponent(doc.id)}`)
  return c.text('Upload Successful')
}

function handleUploadError(c: Context, routeLabel: string, err: unknown) {
  logServerError(routeLabel, err)
  const message = err instanceof Error ? err.message : String(err)
  let title = 'Upload Error'
  if (err instanceof InvalidSpecError) {
    title = 'Invalid OpenAPI Specification'
  } else if (err instanceof StorageError) {
    title = 'Storage Error'
  } else if (err instanceof SsrfBlockedError) {
    title = 'Blocked Target URL'
  }
  return c.html(<AlertBox title={title} message={message} />, 400)
}

uploadApp.post('/api/upload', async (c) => {
  try {
    const user = c.get('user')
    const body = await c.req.parseBody()
    const specFile = body['specFile']
    const modeCheck = resolveUploadMode(user, ((body['mode'] as string) || 'save').trim())
    if ('errorResponse' in modeCheck) {
      return renderPermissionError(c, modeCheck.errorResponse)
    }

    if (!specFile) {
      return c.html(
        <AlertBox title="Upload Failed" message="No OpenAPI specification file was selected." />,
        400
      )
    }

    let filename = 'uploaded-spec.yaml'
    let content = ''

    if (specFile instanceof File) {
      filename = specFile.name || filename
      content = await specFile.text()
    } else if (typeof specFile === 'string') {
      content = specFile
    } else {
      return c.html(
        <AlertBox title="Upload Failed" message="Invalid file format uploaded." />,
        400
      )
    }

    if (!content || !content.trim()) {
      return c.html(
        <AlertBox title="Upload Failed" message="The uploaded file is empty." />,
        400
      )
    }

    return await persistAndRedirect(c, user, modeCheck.mode, filename, content)
  } catch (err: unknown) {
    return handleUploadError(c, 'POST /api/upload', err)
  }
})

uploadApp.post('/api/upload-url', async (c) => {
  try {
    const user = c.get('user')
    const body = await c.req.parseBody()
    const specUrl = ((body['specUrl'] as string) || '').trim()
    const customFilename = ((body['filename'] as string) || '').trim()
    const modeCheck = resolveUploadMode(user, ((body['mode'] as string) || 'save').trim())
    if ('errorResponse' in modeCheck) {
      return renderPermissionError(c, modeCheck.errorResponse)
    }

    if (!specUrl) {
      return c.html(
        <AlertBox title="Import Failed" message="Please provide a valid OpenAPI URL." />,
        400
      )
    }

    const validatedUrl = await validateProxyTargetUrl(specUrl)
    const controller = new AbortController()
    const timeoutId = setTimeout(() => controller.abort(), 15000)

    let content = ''
    try {
      const response = await fetch(validatedUrl.toString(), {
        headers: { Accept: 'application/json, application/yaml, text/yaml, */*' },
        signal: controller.signal
      })
      clearTimeout(timeoutId)

      if (!response.ok) {
        return c.html(
          <AlertBox
            title="Import Failed"
            message={`Remote URL returned HTTP ${response.status} (${response.statusText}).`}
          />,
          400
        )
      }
      content = await response.text()
    } catch (fetchErr: unknown) {
      clearTimeout(timeoutId)
      const msg = fetchErr instanceof Error ? fetchErr.message : String(fetchErr)
      return c.html(<AlertBox title="Import Failed" message={`Could not fetch URL: ${msg}`} />, 400)
    }

    if (!content || !content.trim()) {
      return c.html(<AlertBox title="Import Failed" message="The remote specification is empty." />, 400)
    }

    const urlSegment = validatedUrl.pathname.split('/').filter(Boolean).pop() || validatedUrl.hostname
    const derivedName = (customFilename || urlSegment || 'imported-spec')
      .replace(/[^a-zA-Z0-9._-]/g, '-')
      .replace(/^-+|-+$/g, '') || 'imported-spec'

    return await persistAndRedirect(c, user, modeCheck.mode, derivedName, content)
  } catch (err: unknown) {
    return handleUploadError(c, 'POST /api/upload-url', err)
  }
})
