import { jsx } from 'hono/jsx'
import { raw } from 'hono/html'
import { marked } from 'marked'
import sanitizeHtml from 'sanitize-html'

// Configure marked with GFM and line breaks
marked.setOptions({
  gfm: true,
  breaks: true
})

// Custom renderer for safe external links
marked.use({
  renderer: {
    link({ href, title, text }) {
      const cleanHref = (href || '').replace(/"/g, '&quot;')
      const titleAttr = title ? ` title="${title.replace(/"/g, '&quot;')}"` : ''
      const isExternal = cleanHref.startsWith('http://') || cleanHref.startsWith('https://')
      const targetAttr = isExternal ? ' target="_blank" rel="noopener noreferrer"' : ''
      return `<a href="${cleanHref}"${targetAttr}${titleAttr} class="markdown-link">${text}</a>`
    }
  }
})

const SANITIZE_OPTIONS: sanitizeHtml.IOptions = {
  allowedTags: [
    'h1', 'h2', 'h3', 'h4', 'h5', 'h6',
    'p', 'br', 'hr', 'blockquote',
    'ul', 'ol', 'li',
    'strong', 'em', 'del', 's', 'code', 'pre',
    'a', 'table', 'thead', 'tbody', 'tr', 'th', 'td',
    'span', 'div'
  ],
  allowedAttributes: {
    a: ['href', 'title', 'target', 'rel', 'class'],
    code: ['class'],
    pre: ['class'],
    th: ['align'],
    td: ['align']
  },
  allowedSchemes: ['http', 'https', 'mailto'],
  allowedSchemesAppliedToAttributes: ['href'],
  allowProtocolRelative: false,
  disallowedTagsMode: 'discard'
}

function escapePlainText(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;')
}

export function sanitizeMarkdownHtml(htmlStr: string): string {
  return sanitizeHtml(htmlStr, SANITIZE_OPTIONS)
}

export function renderMarkdown(content?: string | null, inline = false): string {
  if (!content || !content.trim()) return ''
  try {
    const rawHtml = inline
      ? (marked.parseInline(content) as string)
      : (marked.parse(content, { async: false }) as string)
    return sanitizeMarkdownHtml(rawHtml)
  } catch {
    return escapePlainText(content)
  }
}

export interface MarkdownContentProps {
  content?: string | null
  className?: string
  inline?: boolean
}

export const MarkdownContent = ({
  content,
  className = 'markdown-content',
  inline = false
}: MarkdownContentProps) => {
  if (!content || !content.trim()) return null
  const html = renderMarkdown(content, inline)
  if (inline) {
    return <span class={className}>{raw(html)}</span>
  }
  return <div class={className}>{raw(html)}</div>
}
