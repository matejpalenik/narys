export type ForkPath = {
  readonly id: string;
  readonly title: string;
  readonly detail?: string;
  readonly description: string;
  readonly witnesses: readonly string[];
};

export type EdgeFork = {
  readonly source: string;
  readonly target: string;
  readonly paths: readonly ForkPath[];
};

type Endpoint = { x: number; y: number };

// Geometry stays in canvas coordinates. The first path uses the original
// edge handle, and each additional path lands on a distinct target port.
export class ForkLayout {
  private constructor() {}

  public static readonly verticalGap = 168;
  public static readonly sideGap = 292;
  public static readonly rowHeight = 62;

  public static sideOffset(count: number) {
    return 40 + ((count - 1) * this.rowHeight) / 2;
  }

  public static ports(count: number, extent: number, side: boolean) {
    const stride = side ? Math.min(28, (extent - 18) / (count - 1)) : Math.min(176, extent / count);
    return Array.from({ length: count }, (_, i) => extent / 2 + (i - (count - 1) / 2) * stride);
  }

  public static draw(
    source: Endpoint,
    target: Endpoint,
    offsets: readonly number[],
    side: boolean,
    fromSide: boolean,
  ) {
    const mid = (offsets.at(-1) ?? 0) / 2;
    if (side) {
      const rail = source.x + 24;
      const end = target.x - 26;
      return {
        label: { x: source.x + 62, y: source.y - 20 },
        trunk: `M${source.x},${source.y} H${rail - 8} q8,0 8,8`,
        lanes: offsets.map((offset, i) => {
          const y = source.y + 40 + i * this.rowHeight;
          const destination = target.y + offset;
          return {
            x: (rail + end) / 2,
            y,
            width: end - rail - 16,
            path: `M${rail},${source.y + 8} V${y - 8} q0,8 8,8 H${end - 16} C${end + 8},${y} ${end - 8},${destination} ${target.x},${destination}`,
          };
        }),
      };
    }
    const center = target.x + mid;
    const split = target.y - 100;
    const spacing = offsets[1] ?? 144;
    const start = fromSide
      ? `M${source.x},${source.y} H${center - 8} q8,0 8,8`
      : `M${source.x},${source.y} V${source.y + 12} H${center}`;
    return {
      label: { x: center, y: split - 26 },
      trunk: `${start} V${split}`,
      lanes: offsets.map((offset) => {
        const x = target.x + offset;
        const bend = Math.sign(x - center) * 8;
        return {
          x,
          y: split + 50,
          width: spacing - 10,
          path: `M${center},${split} H${x - bend} q${bend},0 ${bend},8 V${target.y}`,
        };
      }),
    };
  }
}
