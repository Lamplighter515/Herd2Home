import { requireFarmContext } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { PageHeader } from "@/components/PageHeader";
import { updateFarmSmsTemplatesAction } from "@/app/actions/sms";
import {
  DEFAULT_DAY_BEFORE_TEMPLATE,
  DEFAULT_READY_TEMPLATE,
  ensureFarmSmsTemplates,
  listTemplatePlaceholders,
  twilioConfigured,
} from "@/lib/sms";
import { SmsTemplateKind } from "@prisma/client";

export default async function SmsTemplatesPage({
  searchParams,
}: {
  searchParams: Promise<{ saved?: string }>;
}) {
  const { farm } = await requireFarmContext();
  const { saved } = await searchParams;
  await ensureFarmSmsTemplates(farm.id);

  const templates = await prisma.farmSmsTemplate.findMany({
    where: { farmId: farm.id },
  });
  const ready =
    templates.find((t) => t.kind === SmsTemplateKind.READY_FOR_PICKUP)?.body ??
    DEFAULT_READY_TEMPLATE;
  const dayBefore =
    templates.find((t) => t.kind === SmsTemplateKind.DAY_BEFORE)?.body ??
    DEFAULT_DAY_BEFORE_TEMPLATE;

  const freshFarm = await prisma.farm.findUniqueOrThrow({ where: { id: farm.id } });

  return (
    <div>
      <PageHeader
        farmName={farm.name}
        title="SMS templates"
        description="Farm-scoped copy for ready-for-pickup and day-before reminders."
      />

      <div className="callout mb-4">
        Mode: <strong>{twilioConfigured() ? "Twilio live" : "queued (dev)"}</strong>. Placeholders:{" "}
        {listTemplatePlaceholders().map((p) => (
          <code key={p} className="mx-1">
            {p}
          </code>
        ))}
      </div>

      {saved ? (
        <div className="card mb-4 p-4" role="status">
          Templates and farm pickup address saved.
        </div>
      ) : null}

      <form action={updateFarmSmsTemplatesAction} className="card space-y-5 p-5">
        <label className="block text-sm">
          <span className="mb-1 block font-semibold">Farm pickup street address (optional)</span>
          <input
            name="pickupAddress"
            defaultValue={freshFarm.pickupAddress ?? ""}
            placeholder="e.g. 1200 County Road 400 W"
            className="w-full rounded-xl border border-[var(--line)] bg-white px-3 py-2"
          />
          <span className="muted mt-1 block text-xs">
            Falls back to city / county when blank. Butcher pickup uses the locker name + city.
          </span>
        </label>

        <label className="block text-sm">
          <span className="mb-1 block font-semibold">Ready for pickup</span>
          <textarea
            name="readyBody"
            rows={4}
            defaultValue={ready}
            className="w-full rounded-xl border border-[var(--line)] bg-white px-3 py-2 font-mono text-sm"
          />
        </label>

        <label className="block text-sm">
          <span className="mb-1 block font-semibold">Day-before reminder</span>
          <textarea
            name="dayBeforeBody"
            rows={4}
            defaultValue={dayBefore}
            className="w-full rounded-xl border border-[var(--line)] bg-white px-3 py-2 font-mono text-sm"
          />
        </label>

        <button type="submit" className="btn">
          Save templates
        </button>
      </form>
    </div>
  );
}
