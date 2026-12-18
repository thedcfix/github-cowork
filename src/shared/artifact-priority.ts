import type { ArtifactItem } from './types';

export type RequestedFormat =
  | 'pdf'
  | 'word'
  | 'excel'
  | 'powerpoint'
  | 'html'
  | 'image'
  | 'csv'
  | 'json'
  | 'markdown';

export function extractRequestedFormats(prompt?: string): Set<RequestedFormat> {
  const result = new Set<RequestedFormat>();
  if (!prompt) return result;
  if (/\bpdf\b/i.test(prompt)) result.add('pdf');
  if (/\b(word|docx?)\b/i.test(prompt)) result.add('word');
  if (/\b(excel|xlsx?|foglio di calcolo|spreadsheet)\b/i.test(prompt)) result.add('excel');
  if (/\b(powerpoint|pptx?|slide|presentazione|deck)\b/i.test(prompt)) result.add('powerpoint');
  if (/\b(html|htm|pagina web|web\s?page|sito web)\b/i.test(prompt)) result.add('html');
  if (/\b(immagine|immagini|image|png|jpg|jpeg|webp|svg|logo|copertina|illustrazione)\b/i.test(prompt)) {
    result.add('image');
  }
  if (/\bcsv\b/i.test(prompt)) result.add('csv');
  if (/\bjson\b/i.test(prompt)) result.add('json');
  if (/\b(markdown|\.md)\b/i.test(prompt)) result.add('markdown');
  return result;
}

function getFileExtension(fileName: string): string {
  const idx = fileName.lastIndexOf('.');
  return idx >= 0 ? fileName.slice(idx + 1).toLowerCase() : '';
}

function matchesRequestedFormat(
  artifact: Pick<ArtifactItem, 'type' | 'fileName'>,
  requested: Set<RequestedFormat>
): boolean {
  const ext = getFileExtension(artifact.fileName);
  if (requested.has('pdf') && (artifact.type === 'pdf' || ext === 'pdf')) return true;
  if (requested.has('word') && (artifact.type === 'word' || ext === 'docx' || ext === 'doc')) return true;
  if (requested.has('excel') && (artifact.type === 'excel' || ext === 'xlsx' || ext === 'xls')) return true;
  if (requested.has('powerpoint') && (artifact.type === 'powerpoint' || ext === 'pptx' || ext === 'ppt')) return true;
  if (requested.has('html') && (ext === 'html' || ext === 'htm')) return true;
  if (requested.has('image') && artifact.type === 'image') return true;
  if (requested.has('csv') && ext === 'csv') return true;
  if (requested.has('json') && ext === 'json') return true;
  if (requested.has('markdown') && (ext === 'md' || ext === 'markdown')) return true;
  return false;
}

export function getArtifactPriority(
  artifact: Pick<ArtifactItem, 'type' | 'fileName'>,
  userPrompt?: string
): number {
  const requested = extractRequestedFormats(userPrompt);
  if (requested.size > 0 && matchesRequestedFormat(artifact, requested)) {
    return 100;
  }
  if (
    artifact.type === 'pdf' ||
    artifact.type === 'word' ||
    artifact.type === 'excel' ||
    artifact.type === 'powerpoint'
  ) {
    return 70;
  }
  if (artifact.type === 'image') {
    return 50;
  }
  const ext = getFileExtension(artifact.fileName);
  if (ext === 'html' || ext === 'htm') {
    return 35;
  }
  return 30;
}

function getNormalizedStem(filePathOrName: string): string {
  const base = filePathOrName.split(/[\\/]/).pop() || filePathOrName;
  const idx = base.lastIndexOf('.');
  const stem = idx >= 0 ? base.slice(0, idx) : base;
  return stem.toLowerCase().replace(/[^a-z0-9]+/g, '');
}

/**
 * Returns true when an `.html`/`.htm` file is likely an intermediate rendering artifact
 * created alongside a `.pdf` deliverable in the same turn, unless the user explicitly requested HTML.
 */
export function isCompanionIntermediateHtml(
  filePathOrName: string,
  siblingFileNames: Iterable<string>,
  userPrompt?: string
): boolean {
  const ext = getFileExtension(filePathOrName);
  if (ext !== 'html' && ext !== 'htm') return false;
  const requested = extractRequestedFormats(userPrompt);
  if (requested.has('html')) return false;

  const targetStem = getNormalizedStem(filePathOrName);
  for (const sibling of siblingFileNames) {
    if (getFileExtension(sibling) !== 'pdf') continue;
    const siblingStem = getNormalizedStem(sibling);
    if (siblingStem && siblingStem === targetStem) {
      return true;
    }
  }
  return false;
}

export function pickPreferredArtifact(
  artifacts: ArtifactItem[],
  userPrompt?: string
): ArtifactItem | null {
  if (artifacts.length === 0) return null;
  let best = artifacts[0];
  let bestScore = getArtifactPriority(best, userPrompt);
  for (let i = 1; i < artifacts.length; i++) {
    const score = getArtifactPriority(artifacts[i], userPrompt);
    if (score >= bestScore) {
      best = artifacts[i];
      bestScore = score;
    }
  }
  return best;
}
