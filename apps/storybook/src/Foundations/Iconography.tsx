import {
  AppWindow,
  ArrowRight,
  ArrowUpRight,
  Box,
  Check,
  ChevronDown,
  ChevronRight,
  CircleAlert,
  CircleDot,
  CircleHelp,
  Component,
  CornerDownRight,
  Crosshair,
  Database,
  ExternalLink,
  FileBox,
  FileCode,
  FileDiff,
  Folder,
  GitFork,
  Info,
  Layers,
  LayoutDashboard,
  Link2,
  ListOrdered,
  Minus,
  MousePointer2,
  MoveRight,
  Pencil,
  Plus,
  Repeat,
  Route,
  ShieldAlert,
  Split,
  SquareFunction,
  SquareTerminal,
  TriangleAlert,
  X,
} from 'lucide-react';

const groups = {
  Architecture: {
    AppWindow,
    ArrowUpRight,
    FileBox,
    Database,
    SquareFunction,
    Component,
    Box,
    SquareTerminal,
    ListOrdered,
    Repeat,
    GitFork,
    Split,
    Route,
    ShieldAlert,
    MousePointer2,
    CornerDownRight,
    Layers,
    Link2,
    CircleDot,
  },
  'Actions and feedback': {
    Plus,
    Minus,
    Crosshair,
    CircleHelp,
    FileCode,
    ExternalLink,
    Pencil,
    MoveRight,
    Check,
    FileDiff,
    ChevronRight,
    ChevronDown,
    CircleAlert,
    Info,
    X,
    Folder,
    LayoutDashboard,
    ArrowRight,
    TriangleAlert,
  },
};

export function Iconography() {
  return (
    <div className="grid gap-8">
      <ul className="flex flex-wrap gap-6">
        {(
          [
            ['size-3', 12],
            ['size-3.5', 14],
            ['size-4', 16],
            ['size-5', 20],
            ['size-6', 24],
          ] as const
        ).map(([size, px]) => (
          <li key={size} className="flex items-center gap-2 font-mono text-xs">
            <FileCode className={size} aria-hidden="true" />
            {size} · {px} px
          </li>
        ))}
      </ul>
      {Object.entries(groups).map(([title, icons]) => (
        <section key={title}>
          <h2 className="mb-3 font-heading font-semibold">{title}</h2>
          <ul className="grid gap-x-6 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-4">
            {Object.entries(icons).map(([name, Icon]) => (
              <li key={name} className="flex items-center gap-3 border-t py-3 font-mono text-xs">
                <Icon className="size-5" aria-hidden="true" />
                {name}
              </li>
            ))}
          </ul>
        </section>
      ))}
    </div>
  );
}
