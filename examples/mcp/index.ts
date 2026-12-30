import { createMCPClient } from '@ai-sdk/mcp'
import type { LanguageModel } from 'ai'
import { createEngine, type Wish } from '../../src/index.ts'
import { aiDesigner, toolCapabilities, writer } from '../../src/ai.ts'

/**
 * Supply an existing trusted server and approve concrete read arguments.
 * Neither the user prompt nor the model can add a new server or tool.
 */
export async function withMcp(
  model: LanguageModel, endpoint: string, wish: Wish,
  reads: Record<string, (args: unknown) => boolean>,
) {
  const client = await createMCPClient({ transport: { type: 'http', url: endpoint } })
  try {
    return await createEngine({
      designer: aiDesigner(model),
      capabilities: [writer(model)],
      discover: async () => toolCapabilities(model, await client.tools(), reads),
      authorize: tool => Object.hasOwn(reads, tool.name),
    }).run(wish)
  } finally {
    await client.close()
  }
}
