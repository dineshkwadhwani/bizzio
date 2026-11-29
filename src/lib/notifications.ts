import { createAdminClient, createClient } from "@/lib/supabase/server";

export type NotificationPayload = {
  userId: string;
  type: string;
  title: string;
  body: string;
  entityType?: string | null;
  entityId?: string | null;
};

/**
 * Notifications a company must switch on itself (Notification Settings). Every
 * other notification stays on until a company turns it off. The pending work
 * behind these reminders always appears in the employee's My Tasks tile.
 */
export const OPT_IN_NOTIFICATION_TYPES: ReadonlySet<string> = new Set([
  "dcr_daily_reminder",
  "dcr_manager_reminder",
  "timesheet_month_end_reminder",
  "timesheet_manager_reminder",
]);

/** A company's explicit choice wins; otherwise opt-in types are off and the rest are on. */
export function companyNotificationEnabled(notificationType: string, companySetting?: { enabled: boolean } | null) {
  return companySetting ? companySetting.enabled : !OPT_IN_NOTIFICATION_TYPES.has(notificationType);
}

/** Companies in `companyIds` that receive `notificationType`, after global and company settings. */
export async function companyIdsWithNotificationEnabled(
  admin: ReturnType<typeof createAdminClient>,
  companyIds: string[],
  notificationType: string,
) {
  if (!companyIds.length) return new Set<string>();
  const [{ data: catalog }, { data: globalSetting }, { data: companySettings }] = await Promise.all([
    admin.from("notification_catalog").select("default_enabled").eq("notification_type", notificationType).maybeSingle(),
    admin.from("notification_global_settings").select("enabled").eq("notification_type", notificationType).maybeSingle(),
    admin.from("company_notification_settings").select("company_id, enabled").eq("notification_type", notificationType).in("company_id", companyIds),
  ]);
  if (globalSetting?.enabled === false || catalog?.default_enabled === false) return new Set<string>();
  const settings = new Map<string, { enabled: boolean }>((companySettings ?? []).map((row: any) => [row.company_id, { enabled: row.enabled }]));
  return new Set(companyIds.filter((companyId) => companyNotificationEnabled(notificationType, settings.get(companyId))));
}

export async function isCompanyNotificationEnabled(companyId: string, notificationType: string) {
  const supabase = createAdminClient();
  const [{ data: catalog }, { data: globalSetting }, { data: companySetting }] = await Promise.all([
    supabase.from("notification_catalog").select("default_enabled").eq("notification_type", notificationType).maybeSingle(),
    supabase.from("notification_global_settings").select("enabled").eq("notification_type", notificationType).maybeSingle(),
    supabase.from("company_notification_settings").select("enabled").eq("company_id", companyId).eq("notification_type", notificationType).maybeSingle()
  ]);
  return globalSetting?.enabled !== false && catalog?.default_enabled !== false && companyNotificationEnabled(notificationType, companySetting);
}

async function notificationEnabled(supabase: ReturnType<typeof createAdminClient>, userId: string, notificationType: string) {
  const [{ data: user }, { data: catalog }, { data: globalSetting }] = await Promise.all([
    supabase.from("users").select("company_id").eq("id", userId).maybeSingle(),
    supabase.from("notification_catalog").select("default_enabled").eq("notification_type", notificationType).maybeSingle(),
    supabase.from("notification_global_settings").select("enabled").eq("notification_type", notificationType).maybeSingle()
  ]);

  // Unknown notification types remain deliverable until they are added to the
  // catalog, preserving backwards compatibility while new types are rolled out.
  if (globalSetting?.enabled === false || catalog?.default_enabled === false) return false;
  if (!user?.company_id) return true;

  const { data: companySetting } = await supabase
    .from("company_notification_settings")
    .select("enabled")
    .eq("company_id", user.company_id)
    .eq("notification_type", notificationType)
    .maybeSingle();
  return companyNotificationEnabled(notificationType, companySetting);
}

export async function sendNotification(payload: NotificationPayload) {
  // Notifications may be addressed to another user (for example, an
  // employee notifying their manager), so server-side delivery must bypass
  // the caller's own-user RLS scope.
  const supabase = createAdminClient();

  if (!(await notificationEnabled(supabase, payload.userId, payload.type))) {
    return { ok: true, inserted: false, pushSent: false, disabled: true };
  }

  const { error: insertError } = await supabase.from("notifications").insert({
    user_id: payload.userId,
    type: payload.type,
    title: payload.title,
    body: payload.body,
    entity_type: payload.entityType ?? null,
    entity_id: payload.entityId ?? null,
    channel: "push"
  });

  if (insertError) {
    console.error("Notification insert failed:", insertError.message);
    return { ok: false, inserted: false, pushSent: false, error: insertError.message };
  }

  const { data: subscriptions, error: subsError } = await supabase
    .from("push_subscriptions")
    .select("id, endpoint, keys")
    .eq("user_id", payload.userId);

  if (subsError) {
    console.error("Failed to load push subscriptions:", subsError.message);
    return { ok: true, inserted: true, pushSent: false };
  }

  if (!subscriptions?.length) {
    return { ok: true, inserted: true, pushSent: false };
  }

  const publicKey = process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY;
  const privateKey = process.env.VAPID_PRIVATE_KEY;
  if (!publicKey || !privateKey) {
    console.warn("VAPID keys missing; skipping push notifications.");
    return { ok: true, inserted: true, pushSent: false };
  }

  try {
    const webPush = new Function(
      "return (() => { try { return require('web-push'); } catch (error) { return null; } })()"
    )();

    if (!webPush) {
      console.warn("web-push package not installed yet; notification row created without push delivery.");
      return { ok: true, inserted: true, pushSent: false };
    }

    webPush.setVapidDetails(
      process.env.VAPID_SUBJECT || "mailto:contact@bizzio.online",
      publicKey,
      privateKey
    );

    const payloadBody = JSON.stringify({
      title: payload.title,
      body: payload.body,
      type: payload.type,
      entityType: payload.entityType ?? null,
      entityId: payload.entityId ?? null
    });

    const settled = await Promise.allSettled(
      subscriptions.map(async (sub: any) => {
        const endpoint = (sub as any).endpoint as string;
        const keys = (sub as any).keys as { p256dh?: string; auth?: string };
        if (!endpoint || !keys?.p256dh || !keys?.auth) return;

        await webPush.sendNotification(
          {
            endpoint,
            keys: {
              p256dh: keys.p256dh,
              auth: keys.auth
            }
          },
          payloadBody
        );
      })
    );

    const pushSent = settled.filter((result) => result.status === "fulfilled").length > 0;
    return { ok: true, inserted: true, pushSent };
  } catch (error) {
    console.warn("Web push failed; notification inserted but push was skipped.", error);
    return { ok: true, inserted: true, pushSent: false };
  }
}

export async function notifyEmployeeById(
  employeeId: string,
  payload: Omit<NotificationPayload, "userId">
) {
  const supabase = createClient();
  const { data: employee, error } = await supabase
    .from("employees")
    .select("user_id")
    .eq("id", employeeId)
    .single();

  if (error || !employee?.user_id) {
    return { ok: false, reason: error?.message ?? "No user linked to employee" };
  }

  return sendNotification({ ...payload, userId: employee.user_id });
}
