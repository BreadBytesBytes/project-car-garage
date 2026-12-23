import {
  classificationInstructions,
  classificationSchema,
  type AIProvider,
} from './index.ts';

export class OpenAIProvider implements AIProvider {
  private readonly apiKey: string;
  private readonly fetcher: typeof fetch;
  constructor(apiKey: string, fetcher: typeof fetch = fetch) {
    this.apiKey = apiKey;
    this.fetcher = fetcher;
  }
  async classify(input: Parameters<AIProvider['classify']>[0]) {
    return this.generate({
      ...input,
      instructions: classificationInstructions,
      schema: classificationSchema,
      name: 'inbox_classification',
    });
  }
  async generate(input: {
    text: string;
    model: string;
    maxOutputTokens: number;
    instructions: string;
    schema: unknown;
    name: string;
  }) {
    // One configured model, one request. No automatic retries or model fallback.
    const response = await this.fetcher('https://api.openai.com/v1/responses', {
      method: 'POST',
      signal: AbortSignal.timeout(30000),
      headers: {
        Authorization: `Bearer ${this.apiKey}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        model: input.model,
        store: false,
        instructions: input.instructions,
        input: input.text,
        max_output_tokens: input.maxOutputTokens,
        text: {
          format: {
            type: 'json_schema',
            name: input.name,
            strict: true,
            schema: input.schema,
          },
        },
      }),
    });
    if (!response.ok) throw Error('Provider unavailable.');
    const data = await response.json();
    if (data.status !== 'completed' || !Array.isArray(data.output))
      throw Error('Provider did not complete.');
    const outputs = data.output.filter(
      (v: { type: string }) => v.type === 'message',
    );
    if (
      outputs.length !== 1 ||
      outputs[0].content?.length !== 1 ||
      outputs[0].content[0].type !== 'output_text'
    )
      throw Error('Invalid provider response.');
    const inputTokens: unknown = data.usage?.input_tokens,
      outputTokens: unknown = data.usage?.output_tokens;
    if (
      !Number.isSafeInteger(inputTokens) ||
      !Number.isSafeInteger(outputTokens) ||
      (inputTokens as number) < 0 ||
      (outputTokens as number) < 0 ||
      (outputTokens as number) > input.maxOutputTokens
    )
      throw Error('Invalid provider usage.');
    return {
      output: JSON.parse(outputs[0].content[0].text),
      inputTokens: inputTokens as number,
      outputTokens: outputTokens as number,
    };
  }
}
