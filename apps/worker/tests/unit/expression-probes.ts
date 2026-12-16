type Lookup = { read?: (value: number) => string };
type Receiver = () => Lookup | null;

export class ExpressionProbes {
  public static indexed(get: Receiver, key: () => 'read', argument: () => number) {
    return get()?.[key()]?.(argument());
  }

  public static access(get: () => Required<Lookup> | null, argument: () => number) {
    return get()?.read(argument());
  }

  public static invoke(get: () => Lookup, argument: () => number) {
    return get().read?.(argument());
  }

  public static guarded(value: { name: string } | null) {
    return typeof value?.name === 'string' ? value.name : undefined;
  }

  public static check(value: unknown) {
    if (typeof value !== 'object' || value === null || !('name' in value)) return false;
    return value.name;
  }

  public static async settled(load: () => Promise<string>) {
    try {
      return await load();
    } catch {
      return 'caught';
    }
  }
}
