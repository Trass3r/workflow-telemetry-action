/* eslint-disable no-console */
import { expect } from 'vitest'

// mermaid.parse diagram blocks must not include the fenced-code markers.
export function extractMermaidDiagram(markdown: string): string {
  const match = markdown.match(/```mermaid\n([\s\S]*?)```/)
  return match ? match[1] : ''
}

// Accept the mermaid instance as a parameter so callers can control how
// and when it is imported (static vs dynamic import, DOM setup, etc.).
export async function assertValidMermaid(
  mermaidInstance: {
    parse(
      text: string,
      options?: { suppressErrors: boolean }
    ): Promise<boolean | string>
  },
  markdown: string
): Promise<void> {
  const diagram = extractMermaidDiagram(markdown)
  expect(diagram.length).toBeGreaterThan(0)
  const result = await mermaidInstance.parse(diagram, { suppressErrors: true })
  if (result === false) {
    // Parse again without suppressing so we get a helpful error message.
    await mermaidInstance.parse(diagram)
  }
  expect(result).not.toBe(false)
}
