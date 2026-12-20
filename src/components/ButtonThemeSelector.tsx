import { Layers } from 'lucide-react';

export function ButtonThemeSelector() {
  return (
    <div className="space-y-2.5">
      <div className="flex items-center gap-2.5">
        <div className="neu-inner-sm w-9 h-9 rounded-xl flex items-center justify-center shrink-0 text-[#dc2626]">
          <Layers className="w-4 h-4" />
        </div>
        <div>
          <p className="text-sm font-bold text-neutral-900">
            3D Neumorphism Surface
          </p>
          <p className="text-xs text-neutral-600">
            Clean background-free light canvas using raised outer and recessed inner 3D depth in Red, Black &amp; White with Red &amp; Green buttons.
          </p>
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-3 pt-1">
        <div className="neu-outer-sm px-3.5 py-2 rounded-xl flex items-center gap-2 text-xs font-semibold text-neutral-800">
          <span className="w-3 h-3 rounded-full bg-[#dc2626] shrink-0" />
          <span>Red Accent</span>
        </div>
        <div className="neu-outer-sm px-3.5 py-2 rounded-xl flex items-center gap-2 text-xs font-semibold text-neutral-800">
          <span className="w-3 h-3 rounded-full bg-[#15803d] shrink-0" />
          <span>Green Action</span>
        </div>
        <div className="neu-inner-sm px-3.5 py-2 rounded-xl flex items-center gap-2 text-xs font-semibold text-neutral-700">
          <span className="w-3 h-3 rounded-full bg-[#18181b] shrink-0" />
          <span>Black &amp; White</span>
        </div>
      </div>
    </div>
  );
}
