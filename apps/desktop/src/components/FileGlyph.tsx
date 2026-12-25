import { cn } from "@/lib/cn";

const COLOR: Record<string, string> = { pdf: "bg-[#a5463b]", docx: "bg-[#335c94]", doc: "bg-[#335c94]", pptx: "bg-[#b8693a]", ppt: "bg-[#b8693a]", epub: "bg-[#5b6e4a]", jpg: "bg-[#6b5a8e]", jpeg: "bg-[#6b5a8e]", png: "bg-[#6b5a8e]" };

/** A small document, coloured by file type. `name` is the file's name; `small` fits a menu or a narrow row. */
export function FileGlyph({ name, small = false }: { name: string; small?: boolean }) {
  const ext = (/\.([a-z0-9]{2,5})$/i.exec(name)?.[1] ?? "").toLowerCase();
  return <span aria-hidden className={cn("grid shrink-0 place-items-end justify-items-center rounded-s-[2px] font-semibold uppercase leading-none text-white", small ? "h-5 w-4 rounded-e-[4px] pb-0.5 text-[0rem]" : "h-9 w-[30px] rounded-e-lg pb-1 text-[0.59375rem]", COLOR[ext] ?? "bg-[#4d5a56]")}>{ext.slice(0, 4)}</span>;
}
