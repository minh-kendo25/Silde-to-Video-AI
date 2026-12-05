import { useLayoutEffect, useRef } from 'react';
import { createPortal } from 'react-dom';

export interface TimelineMenuAction {
  label: string;
  run: () => void;
  disabled?: boolean;
  danger?: boolean;
}

export function TimelineClipMenu({ position, title, actions, onClose }: {
  position: { x: number; y: number };
  title: string;
  actions: TimelineMenuAction[];
  onClose: () => void;
}) {
  const panel = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const menu = panel.current!;
    const anchor = document.activeElement as HTMLElement | null;
    const bounds = menu.getBoundingClientRect();
    menu.style.left = `${Math.max(8, Math.min(position.x, window.innerWidth - bounds.width - 8))}px`;
    menu.style.top = `${Math.max(8, Math.min(position.y, window.innerHeight - bounds.height - 8))}px`;
    (menu.querySelector<HTMLElement>('button:not(:disabled)') ?? menu).focus();
    const pointer = (event: PointerEvent) => { if (!menu.contains(event.target as Node)) onClose(); };
    document.addEventListener('pointerdown', pointer);
    window.addEventListener('resize', onClose);
    return () => {
      document.removeEventListener('pointerdown', pointer);
      window.removeEventListener('resize', onClose);
      if (menu.contains(document.activeElement)) anchor?.focus();
    };
  }, [position, onClose]);

  return createPortal(<div ref={panel} tabIndex={-1} role="menu" aria-label={title} className="fixed z-[90] w-max min-w-52 max-w-[calc(100vw-16px)] rounded-lg border border-slate-200 bg-white p-1.5 text-sm text-slate-900 shadow-xl dark:border-white/15 dark:bg-[#17191d] dark:text-slate-100" onContextMenu={event => event.preventDefault()} onKeyDown={event => {
    if (event.key === 'Escape' || event.key === 'Tab') { event.preventDefault(); onClose(); return; }
    if (!['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(event.key)) return;
    event.preventDefault();
    const buttons = [...event.currentTarget.querySelectorAll<HTMLButtonElement>('button:not(:disabled)')];
    if (!buttons.length) return;
    const current = buttons.indexOf(document.activeElement as HTMLButtonElement);
    const next = event.key === 'Home' ? 0 : event.key === 'End' ? buttons.length - 1 : (current + (event.key === 'ArrowDown' ? 1 : -1) + buttons.length) % buttons.length;
    buttons[next].focus();
  }}>
    <div className="border-b border-slate-200 px-2 py-1.5 text-xs font-medium text-slate-600 dark:border-white/10 dark:text-slate-300">{title}</div>
    {actions.map(action => <button type="button" role="menuitem" key={action.label} disabled={action.disabled} onClick={() => { onClose(); action.run(); }} className={`block w-full rounded px-2 py-1.5 text-left hover:bg-slate-100 focus:bg-slate-100 focus:outline-none disabled:opacity-40 dark:hover:bg-white/10 dark:focus:bg-white/10 ${action.danger ? 'text-rose-600 dark:text-rose-400' : ''}`}>{action.label}</button>)}
  </div>, document.body);
}
