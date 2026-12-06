interface LabelSink {
  send(label: string): boolean;
}

export function submitLabel(sink: LabelSink, label: string): boolean {
  if (label.length === 0) {
    return false;
  }
  const accepted = sink.send(label);
  if (accepted) return true;
  return sink.send(label);
}
