import React from 'react';
import { Sun, Moon } from 'lucide-react';
import { useTheme } from '../context/ThemeContext';

export const WorkspaceHeader: React.FC = () => {
  const { isDark, toggleTheme } = useTheme();

  return (
    <header className="pt-8 pb-6 border-b border-[#E6E4DD]">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          {/* Breadcrumb / Label */}
          <div className="flex items-center gap-2 text-xs font-semibold tracking-wider text-[#75736E] uppercase font-mono mb-2">
            <span>SIGNAL LAB</span>
            <span aria-hidden="true" className="text-[#A8A69E]">/</span>
            <span className="text-[#C85A32]">WORKSPACE</span>
          </div>

          {/* Title */}
          <h1 className="text-2xl sm:text-3xl font-bold tracking-tight text-[#1A1917]">
            Your workspace
          </h1>

          {/* Subtitle */}
          <p className="mt-1.5 text-sm sm:text-base text-[#65635E] max-w-2xl text-balance">
            Explore signals, systems, and the mathematics behind them.
          </p>
        </div>

        <button
          type="button"
          onClick={toggleTheme}
          className="self-start sm:self-auto inline-flex items-center gap-2 px-3 py-1.5 rounded-md bg-[#FAF9F6] border border-[#E6E4DD] hover:bg-[#F3F2EC] text-xs font-mono font-semibold text-[#1A1917] transition-colors cursor-pointer shrink-0 shadow-2xs"
          aria-label={isDark ? 'Switch to Light Mode' : 'Switch to Dark Mode'}
        >
          {isDark ? (
            <>
              <Sun className="w-3.5 h-3.5 text-[#E2734A]" />
              <span>Light Mode</span>
            </>
          ) : (
            <>
              <Moon className="w-3.5 h-3.5 text-[#585651]" />
              <span>Dark Mode</span>
            </>
          )}
        </button>
      </div>
    </header>
  );
};
