import React, { Suspense, lazy } from 'react';
import { UserCheck, X } from 'lucide-react';
import { useShallow } from 'zustand/react/shallow';
import { useVttStore } from '../../stores/useVttStore';

const CharacterSheetView = lazy(() =>
  import('./CharacterSheet').then((m) => ({ default: m.CharacterSheetView }))
);

export const CharacterDrawer: React.FC = () => {
  const { role, characterDrawerOpen, setCharacterDrawerOpen, characterName, characterBuilt } =
    useVttStore(
      useShallow((s) => ({
        role: s.role,
        characterDrawerOpen: s.characterDrawerOpen,
        setCharacterDrawerOpen: s.setCharacterDrawerOpen,
        characterName: s.character.name,
        characterBuilt: s.characterBuilt,
      }))
    );

  if (!characterDrawerOpen) return null;

  return (
    <div
      className="fixed inset-0 z-40 flex justify-end bg-black/55 backdrop-blur-[1px]"
      onClick={() => setCharacterDrawerOpen(false)}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="flex h-full w-full max-w-4xl flex-col border-l border-gold-500/40 bg-obsidian-950 shadow-2xl"
      >
        <div className="flex items-center justify-between border-b border-gold-500/30 bg-obsidian-900 px-4 py-2.5">
          <div className="flex items-center gap-2">
            <UserCheck className="h-4 w-4 text-gold-400" />
            <span className="font-fantasy text-sm font-bold text-gold-300">
              {role === 'PL' && !characterBuilt ? '创建你的冒险者' : `人物卡 · ${characterName}`}
            </span>
          </div>
          <button
            type="button"
            onClick={() => setCharacterDrawerOpen(false)}
            className="rounded-lg p-1 text-slate-400 hover:bg-obsidian-800 hover:text-white"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="flex-1 min-h-0">
          <Suspense
            fallback={
              <div className="flex h-full items-center justify-center text-xs text-gold-300/80">
                正在载入人物卡...
              </div>
            }
          >
            <CharacterSheetView compact />
          </Suspense>
        </div>
      </div>
    </div>
  );
};
