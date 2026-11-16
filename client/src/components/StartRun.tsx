import { useState } from "react";
import { useNavigate } from "react-router-dom";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { PlayCircle } from "lucide-react";
import { api, ApiError } from "../lib/api";
import { useChildren } from "../lib/hooks";
import type { RunDetail } from "../lib/types";
import { years } from "../lib/format";
import { Alert, Button, Dialog } from "./ui";

/** «ابدأ النشاط»: pick which children are taking part, then create an in-progress run. */
export function StartRunButton({ activityId, preselected = [], label = "ابدأ النشاط", size = "lg" }: { activityId: string; preselected?: string[]; label?: string; size?: "md" | "lg" }) {
  const [open, setOpen] = useState(false);
  const kids = useChildren();
  const [selected, setSelected] = useState<string[]>(preselected);
  const nav = useNavigate();
  const qc = useQueryClient();
  const start = useMutation({
    mutationFn: () => api.post<{ run: RunDetail }>("/api/runs", { activityId, childIds: selected }),
    onSuccess: (r) => {
      qc.invalidateQueries({ queryKey: ["runs"] });
      nav(`/app/runs/${r.run.id}`);
    },
  });
  return (
    <>
      <Button size={size} onClick={() => (kids.data?.length ? setOpen(true) : start.mutate())} loading={start.isPending && !open}>
        <PlayCircle className="h-5 w-5" aria-hidden /> {label}
      </Button>
      {start.error && !open && <Alert tone="error">{(start.error as ApiError).message}</Alert>}
      <Dialog open={open} onClose={() => setOpen(false)} title="من يشارك في النشاط؟">
        <fieldset className="flex flex-col gap-2">
          <legend className="mb-2 text-sm text-muted-foreground">اختيار الأطفال اختياري ويساعد في التقرير الشهري.</legend>
          {kids.data?.map((k) => (
            <label key={k.id} className="flex min-h-12 cursor-pointer items-center gap-3 rounded-xl border border-border px-3 hover:bg-muted">
              <input
                type="checkbox"
                className="h-5 w-5 accent-[var(--color-primary-strong)]"
                checked={selected.includes(k.id)}
                onChange={(e) => setSelected(e.target.checked ? [...selected, k.id] : selected.filter((x) => x !== k.id))}
              />
              <span className="text-xl" aria-hidden>
                {k.avatar}
              </span>
              <span className="font-bold">{k.nickname}</span>
              <span className="text-sm text-muted-foreground">{years(k.age)}</span>
            </label>
          ))}
        </fieldset>
        {start.error && <Alert tone="error" className="mt-3">{(start.error as ApiError).message}</Alert>}
        <div className="mt-5 flex gap-2">
          <Button onClick={() => start.mutate()} loading={start.isPending}>
            ابدأ الآن
          </Button>
          <Button variant="outline" onClick={() => setOpen(false)}>
            إلغاء
          </Button>
        </div>
      </Dialog>
    </>
  );
}
