import type { Diet, Workout } from "@/server/fitness";

export function WorkoutView({ w }: { w: Workout }) {
  return (
    <div className="space-y-4">
      {w.summary && <p className="text-sm text-muted-foreground">{w.summary}</p>}
      <div className="grid gap-4 md:grid-cols-2">
        {w.days.map((d, i) => (
          <div key={i} className="rounded-lg border">
            <p className="border-b bg-zinc-50 px-3 py-2 text-sm font-semibold">
              {d.name} <span className="font-normal text-muted-foreground">· {d.focus}</span>
            </p>
            <table className="w-full text-sm">
              <tbody className="divide-y">
                {d.exercises.map((e, j) => (
                  <tr key={j}>
                    <td className="px-3 py-1.5">
                      {e.name}
                      {e.notes && <span className="block text-xs text-muted-foreground">{e.notes}</span>}
                    </td>
                    <td className="tabular px-3 py-1.5 text-right whitespace-nowrap text-muted-foreground">
                      {e.sets} × {e.reps}
                      <span className="block text-xs">rest {e.rest}</span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ))}
      </div>
      {w.notes.length > 0 && (
        <ul className="list-disc space-y-1 pl-5 text-sm text-muted-foreground">
          {w.notes.map((n, i) => (
            <li key={i}>{n}</li>
          ))}
        </ul>
      )}
    </div>
  );
}

export function DietView({ d }: { d: Diet }) {
  return (
    <div className="space-y-4">
      {d.summary && <p className="text-sm text-muted-foreground">{d.summary}</p>}
      <div className="grid grid-cols-4 gap-2 text-center">
        {[
          ["kcal", d.calories],
          ["Protein", `${d.proteinG} g`],
          ["Carbs", `${d.carbsG} g`],
          ["Fat", `${d.fatG} g`],
        ].map(([k, v]) => (
          <div key={k} className="rounded-lg border bg-zinc-50 p-2">
            <p className="tabular text-base font-semibold">{v}</p>
            <p className="text-xs text-muted-foreground">{k}</p>
          </div>
        ))}
      </div>
      <ol className="space-y-3">
        {d.meals.map((m, i) => (
          <li key={i} className="flex gap-3">
            <span className="tabular w-12 shrink-0 pt-0.5 text-xs font-semibold text-muted-foreground">{m.time}</span>
            <div>
              <p className="text-sm font-medium">{m.name}</p>
              <ul className="text-sm text-zinc-700">
                {m.items.map((it, j) => (
                  <li key={j}>• {it}</li>
                ))}
              </ul>
            </div>
          </li>
        ))}
      </ol>
      {d.notes.length > 0 && (
        <ul className="list-disc space-y-1 pl-5 text-sm text-muted-foreground">
          {d.notes.map((n, i) => (
            <li key={i}>{n}</li>
          ))}
        </ul>
      )}
    </div>
  );
}
