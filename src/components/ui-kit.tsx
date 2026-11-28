import { jsx } from 'hono/jsx'

export interface PageShellProps {
  title: string
  icon?: unknown
  badge?: unknown
  subtitle?: unknown
  breadcrumb?: unknown
  actions?: unknown
  xData?: string
  children?: unknown
}

export function PageShell({
  title,
  icon,
  badge,
  subtitle,
  breadcrumb,
  actions,
  xData,
  children
}: PageShellProps) {
  return (
    <div class="ui-page-shell" {...(xData ? { 'x-data': xData } : {})}>
      <div class="ui-page-inner">
        <header class="ui-page-header">
          <div class="ui-page-header-main">
            {breadcrumb && <div class="ui-page-breadcrumb">{breadcrumb}</div>}
            <h1 class="ui-page-title">
              {icon}
              <span>{title}</span>
              {badge}
            </h1>
            {subtitle && <div class="ui-page-subtitle">{subtitle}</div>}
          </div>
          {actions && <div class="ui-page-actions">{actions}</div>}
        </header>
        <div class="ui-page-stack">{children}</div>
      </div>
    </div>
  )
}

export interface CardProps {
  title?: unknown
  description?: string
  actions?: unknown
  xShow?: string
  xCloak?: boolean
  className?: string
  children?: unknown
}

export function Card({
  title,
  description,
  actions,
  xShow,
  xCloak,
  className,
  children
}: CardProps) {
  const classes = ['settings-card', className].filter(Boolean).join(' ')
  return (
    <section
      class={classes}
      {...(xShow ? { 'x-show': xShow } : {})}
      {...(xCloak ? { 'x-cloak': true } : {})}
    >
      {(title || description || actions) && (
        <div class="settings-card-header">
          <div>
            {title && <h2 class="settings-card-title">{title}</h2>}
            {description && <p class="settings-card-desc">{description}</p>}
          </div>
          {actions}
        </div>
      )}
      {children}
    </section>
  )
}

export interface CardBodyProps {
  className?: string
  children?: unknown
}

export function CardBody({ className, children }: CardBodyProps) {
  const classes = ['settings-card-body', className].filter(Boolean).join(' ')
  return <div class={classes}>{children}</div>
}

export interface CardDrawerProps {
  xShow?: string
  xCloak?: boolean
  children?: unknown
}

export function CardDrawer({ xShow, xCloak, children }: CardDrawerProps) {
  return (
    <div
      class="settings-card-body settings-collapsible-drawer"
      {...(xShow ? { 'x-show': xShow } : {})}
      {...(xCloak ? { 'x-cloak': true } : {})}
    >
      {children}
    </div>
  )
}

export interface TableHeaderColumn {
  label: string
  alignRight?: boolean
  className?: string
}

export interface CardTableProps {
  headers: TableHeaderColumn[]
  wrapperClassName?: string
  children?: unknown
}

export function CardTable({ headers, wrapperClassName, children }: CardTableProps) {
  const wrapperClasses = ['settings-table-wrapper', wrapperClassName].filter(Boolean).join(' ')
  return (
    <div class={wrapperClasses}>
      <table class="settings-table">
        <thead>
          <tr>
            {headers.map((col) => {
              const thClasses = [col.alignRight ? 'text-right' : '', col.className]
                .filter(Boolean)
                .join(' ')
              return <th class={thClasses || undefined}>{col.label}</th>
            })}
          </tr>
        </thead>
        <tbody>{children}</tbody>
      </table>
    </div>
  )
}

export interface CardEmptyStateProps {
  message: string
  xShow?: string
}

export function CardEmptyState({ message, xShow }: CardEmptyStateProps) {
  return (
    <div class="settings-empty-state" {...(xShow ? { 'x-show': xShow } : {})}>
      {message}
    </div>
  )
}

export interface FormRowProps {
  xShow?: string
  xCloak?: boolean
  children?: unknown
}

export function FormRow({ xShow, xCloak, children }: FormRowProps) {
  return (
    <div
      class="form-row-2"
      {...(xShow ? { 'x-show': xShow } : {})}
      {...(xCloak ? { 'x-cloak': true } : {})}
    >
      {children}
    </div>
  )
}

export interface FormFieldProps {
  label: string
  htmlFor?: string
  hint?: unknown
  xShow?: string
  xCloak?: boolean
  children?: unknown
}

export function FormField({ label, htmlFor, hint, xShow, xCloak, children }: FormFieldProps) {
  return (
    <div
      class="form-group"
      {...(xShow ? { 'x-show': xShow } : {})}
      {...(xCloak ? { 'x-cloak': true } : {})}
    >
      <label class="form-label" for={htmlFor}>
        <span>{label}</span>
        {hint && <span class="form-label-hint">{hint}</span>}
      </label>
      {children}
    </div>
  )
}

export interface FormActionsProps {
  children?: unknown
}

export function FormActions({ children }: FormActionsProps) {
  return <div class="settings-form-actions">{children}</div>
}
