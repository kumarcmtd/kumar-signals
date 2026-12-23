// Keeps a new Ai Happy module from taking the page down: if the module throws, only its own box is replaced by a
// short notice and every other panel keeps working.

import { Component, type ReactNode } from "react";

export class ModuleGuard extends Component<{ name: string; children: ReactNode }, { failed: boolean }> {
  state = { failed: false };

  static getDerivedStateFromError() {
    return { failed: true };
  }

  render() {
    if (this.state.failed) return <p className="rounded-2xl bg-white/80 px-3 py-2 text-[11.5px] font-bold text-slate-500">{`${this.props.name}: paused after a module error — the rest of Ai Happy is unaffected.`}</p>;
    return this.props.children;
  }
}
