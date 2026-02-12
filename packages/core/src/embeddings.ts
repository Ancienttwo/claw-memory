import { execSync } from 'node:child_process';
import type { EmbeddingProvider, TextGenerator } from './types.js';

/**
 * QMD-based embedding provider.
 * Uses `qmd embed-text` CLI to generate embeddings locally.
 */
export class QmdEmbeddingProvider implements EmbeddingProvider {
  dimensions = 768;
  private qmdPath: string;

  constructor(qmdPath = 'qmd') {
    this.qmdPath = qmdPath;
  }

  async generate(text: string): Promise<Float32Array | null> {
    try {
      const sanitized = text.replace(/'/g, "'\\''");
      const result = execSync(
        `${this.qmdPath} embed-text '${sanitized}' --json`,
        { encoding: 'utf-8', timeout: 30000 }
      );
      const data = JSON.parse(result);
      if (Array.isArray(data.embedding)) {
        this.dimensions = data.embedding.length;
        return new Float32Array(data.embedding);
      }
      if (Array.isArray(data)) {
        this.dimensions = data.length;
        return new Float32Array(data);
      }
      return null;
    } catch (error) {
      console.error('[claw-memory] QMD embedding failed:', error);
      return null;
    }
  }
}

/**
 * QMD-based text generator.
 * Uses QMD's query-expansion model for lightweight text generation tasks
 * like memory consolidation and fact extraction.
 */
export class QmdTextGenerator implements TextGenerator {
  private qmdPath: string;

  constructor(qmdPath = 'qmd') {
    this.qmdPath = qmdPath;
  }

  async generate(prompt: string): Promise<string | null> {
    try {
      const sanitized = prompt.replace(/'/g, "'\\''");
      const result = execSync(
        `${this.qmdPath} generate '${sanitized}' --max-tokens 512`,
        { encoding: 'utf-8', timeout: 60000 }
      );
      return result.trim() || null;
    } catch {
      return null;
    }
  }
}

/**
 * Create an embedding provider. Only QMD supported.
 */
export function createEmbeddingProvider(
  qmdPath?: string
): EmbeddingProvider {
  return new QmdEmbeddingProvider(qmdPath);
}

/**
 * Create a text generator. Only QMD supported.
 */
export function createTextGenerator(
  qmdPath?: string
): TextGenerator {
  return new QmdTextGenerator(qmdPath);
}
