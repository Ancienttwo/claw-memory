import { execSync } from 'node:child_process';
import type { EmbeddingProvider } from './types.js';

/**
 * QMD-based embedding provider.
 * Uses `qmd embed-text` CLI to generate embeddings locally.
 */
export class QmdEmbeddingProvider implements EmbeddingProvider {
  dimensions = 768; // default for QMD's embedding model
  private qmdPath: string;

  constructor(qmdPath = 'qmd') {
    this.qmdPath = qmdPath;
  }

  async generate(text: string): Promise<Float32Array | null> {
    try {
      // QMD provides embed-text subcommand for generating embeddings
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
 * Ollama-based embedding provider.
 * Calls local Ollama API for embedding generation.
 */
export class OllamaEmbeddingProvider implements EmbeddingProvider {
  dimensions: number;
  private url: string;
  private model: string;

  constructor(url = 'http://127.0.0.1:11434', model = 'nomic-embed-text', dimensions = 768) {
    this.url = url;
    this.model = model;
    this.dimensions = dimensions;
  }

  async generate(text: string): Promise<Float32Array | null> {
    try {
      const response = await fetch(`${this.url}/api/embed`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ model: this.model, input: text }),
      });

      if (!response.ok) {
        console.error(`[claw-memory] Ollama error: ${response.status}`);
        return null;
      }

      const data = await response.json() as { embeddings?: number[][] };
      if (data.embeddings?.[0]) {
        return new Float32Array(data.embeddings[0]);
      }
      return null;
    } catch (error) {
      console.error('[claw-memory] Ollama unreachable:', error);
      return null;
    }
  }
}

/**
 * Create an embedding provider based on config.
 */
export function createEmbeddingProvider(
  type: 'qmd' | 'ollama' | 'none',
  options?: {
    qmdPath?: string;
    ollamaUrl?: string;
    ollamaModel?: string;
    dimensions?: number;
  }
): EmbeddingProvider | null {
  switch (type) {
    case 'qmd':
      return new QmdEmbeddingProvider(options?.qmdPath);
    case 'ollama':
      return new OllamaEmbeddingProvider(
        options?.ollamaUrl,
        options?.ollamaModel,
        options?.dimensions
      );
    case 'none':
      return null;
  }
}
