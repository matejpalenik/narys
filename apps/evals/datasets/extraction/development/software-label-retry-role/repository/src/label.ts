interface LabelSink {
  send(label: string): boolean;
}

export function submitLabel(sink: LabelSink, label: string): boolean {
  const accepted = sink.send(label);
  if (accepted) return true;
  return sink.send(label);
}
