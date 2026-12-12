/** Preserves Git path bytes while keeping ordinary repository paths readable in the inventory. */
export class GitTreePath {
  static readonly #utf8: TextDecoder = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true });

  /** Encodes arbitrary Git path bytes. Literal percent signs are always escaped. */
  public static fromBytes(bytes: Uint8Array): string {
    const segments: string[] = [];
    let start = 0;
    for (let end = 0; end <= bytes.length; end++) {
      if (end === bytes.length || bytes[end] === 47) {
        segments.push(GitTreePath.#encodeSegment(bytes.subarray(start, end)));
        start = end + 1;
      }
    }
    return segments.join('/');
  }

  /** Converts a Unicode source path, such as a SCIP document path, into an inventory key. */
  public static fromText(path: string): string {
    return path.replaceAll('%', '%25');
  }

  static #encodeSegment(bytes: Uint8Array): string {
    try {
      return this.fromText(GitTreePath.#utf8.decode(bytes));
    } catch {
      return Array.from(bytes, (byte) =>
        byte >= 32 && byte < 127 && byte !== 37
          ? String.fromCharCode(byte)
          : '%' + byte.toString(16).toUpperCase().padStart(2, '0'),
      ).join('');
    }
  }

  /** Recovers a path suitable for a Unicode filesystem or returns absence for a byte-only path. */
  public static toText(path: string): string | undefined {
    try {
      return decodeURIComponent(path);
    } catch {
      return undefined;
    }
  }

  /** Escapes byte-only paths and whitespace that would be ambiguous in a rendered label. */
  public static display(path: string): string {
    return path
      .split('/')
      .map((segment) => {
        const decoded = this.toText(segment);
        // A single interior ASCII space displays unambiguously. Boundary and repeated spaces collapse.
        const escaped = (decoded ?? segment)
          .replaceAll('\\', '\\\\')
          .replace(/^ +| +$| {2,}|[^\S ]|[\u0000-\u001F\u007F-\u009F]/g, (characters) =>
            Array.from(
              characters,
              (character) =>
                '\\u' + character.charCodeAt(0).toString(16).toUpperCase().padStart(4, '0'),
            ).join(''),
          );
        if (decoded !== undefined) return escaped;
        return escaped.replace(/%([0-9A-F]{2})/g, (match: string, byte: string) =>
          match === '%25' ? '%' : '\\x' + byte,
        );
      })
      .join('/');
  }

  /** Accepts a literal fragment or a fragment copied from the displayed Git byte path. */
  public static searchText(query: string): string {
    return query.replace(
      /\\\\|\\x([0-9A-F]{2})|\\u([0-9A-F]{4})|%/gi,
      (escaped: string, byte?: string, codeUnit?: string) => {
        if (escaped === '%') return '%25';
        if (byte !== undefined) return '%' + byte;
        if (codeUnit !== undefined)
          return this.fromText(String.fromCharCode(parseInt(codeUnit, 16)));
        return '\\';
      },
    );
  }

  /** Encodes an inventory path as GitHub URL path segments, retaining exact byte escapes. */
  public static forSourceUrl(path: string): string {
    return path
      .split('/')
      .map((segment) => encodeURIComponent(segment).replace(/%25([\dA-F]{2})/g, '%$1'))
      .join('/');
  }
}
