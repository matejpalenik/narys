export function previewLine(text: string, lineNumber: number): string {
  const normalizedText = text.replace(/\r\n/g, '\n');
  const [firstLine = ''] = normalizedText.split('\n', 1);
  return `${lineNumber}: ${firstLine}`;
}
