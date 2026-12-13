import nodes from './figma.json';

const references: Readonly<Record<string, string>> = nodes;

export function designUrl(nodeId: string) {
  return `https://www.figma.com/design/cJdCzvYlJVrjKhQux3pw1E/Narys-Design-System?node-id=${nodeId.replace(':', '-')}`;
}

export function storyDesign(storyId: string) {
  const node = references[storyId];
  return node && designUrl(node);
}
