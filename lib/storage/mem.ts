// Папка в памяти с тем же API, что у FileSystemDirectoryHandle (та часть, что нужна импорту).
// Облачный импорт сперва раскладывает трек сюда общим кодом importGroup, а потом заливает файлы.

class MemFile {
  readonly kind = "file" as const;
  constructor(
    public name: string,
    public blob: Blob = new Blob([]),
  ) {}
  async getFile() {
    return new File([this.blob], this.name, { type: this.blob.type });
  }
  async createWritable() {
    const parts: BlobPart[] = [];
    return {
      write: async (data: BlobPart) => {
        parts.push(data);
      },
      close: async () => {
        const type = parts.find((p): p is Blob => p instanceof Blob)?.type ?? "";
        this.blob = new Blob(parts, { type });
      },
    };
  }
}

const notFound = (name: string) => new DOMException(`${name} не найден`, "NotFoundError");

export class MemDir {
  readonly kind = "directory" as const;
  private items = new Map<string, MemDir | MemFile>();
  constructor(public name: string) {}

  async getDirectoryHandle(name: string, opts?: { create?: boolean }) {
    const it = this.items.get(name);
    if (it instanceof MemDir) return it;
    if (it || !opts?.create) throw notFound(name);
    const d = new MemDir(name);
    this.items.set(name, d);
    return d;
  }
  async getFileHandle(name: string, opts?: { create?: boolean }) {
    const it = this.items.get(name);
    if (it instanceof MemFile) return it;
    if (it || !opts?.create) throw notFound(name);
    const f = new MemFile(name);
    this.items.set(name, f);
    return f;
  }
  async removeEntry(name: string) {
    if (!this.items.delete(name)) throw notFound(name);
  }
  async *values() {
    yield* this.items.values();
  }
  async isSameEntry(other: unknown) {
    return other === this;
  }
  /** Файлы папки (без вложенных). */
  files() {
    return [...this.items.values()].filter((x): x is MemFile => x instanceof MemFile);
  }
  /** Подменить себя как FileSystemDirectoryHandle для общего кода. */
  asHandle() {
    return this as unknown as FileSystemDirectoryHandle;
  }
}
