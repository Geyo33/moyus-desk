// Keeps the companion window at the size the scene needs. On a display scaling change Windows
// resizes the window itself, sometimes after the app's own resize, so any reported size that
// differs from the wanted one is set again, whatever order the events arrive in.

export class SizeKeeper {
  private wanted: { w: number; h: number } | null = null;

  constructor(private setSize: (w: number, h: number) => void) {}

  /** The size the scene needs now (physical px). */
  want(w: number, h: number) {
    if (this.wanted?.w === w && this.wanted?.h === h) return;
    this.wanted = { w, h };
    this.setSize(w, h);
  }

  /** The window reports its actual size (physical px). */
  resized(w: number, h: number) {
    if (!this.wanted || (w === this.wanted.w && h === this.wanted.h)) return;
    this.setSize(this.wanted.w, this.wanted.h);
  }
}
