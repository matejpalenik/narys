import figma from 'figma';

export class Snippet {
  // A Figma text override is data, even when it contains JSX, quotes or newlines.
  static text(property: string): string {
    return JSON.stringify(figma.selectedInstance.getString(property));
  }

  static child(layer: string): figma.ResultSection[] {
    const child = figma.selectedInstance.findInstance(layer);
    if (child.type !== 'INSTANCE') throw new Error(`Expected nested instance ${layer}`);
    return child.executeTemplate().example;
  }

  static choice<T>(property: string, values: Record<string, T>): T {
    const value = figma.selectedInstance.getEnum(property, values);
    if (value === undefined) throw new Error(`Unsupported ${property} value`);
    return value;
  }
}
