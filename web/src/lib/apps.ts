/**
 * Mirror of the Android AppRegistry — keep package names in sync with
 * android/.../apps/AppRegistry.kt.
 */
export interface AppInfo {
  packageName: string
  name: string
  emoji: string
  storeCategory: 'messaging' | 'social' | 'dating' | 'professional' | 'other'
  categoryLabel: string
  messaging: boolean
  /** Honest capability note shown in app management. */
  capability: string
}

const STORE_CATEGORY_LABELS: Record<AppInfo['storeCategory'], string> = {
  messaging: 'Messaging',
  social: 'Social',
  dating: 'Dating',
  professional: 'Professional',
  other: 'Other',
}

function app(
  packageName: string,
  name: string,
  emoji: string,
  storeCategory: AppInfo['storeCategory'],
  messaging: boolean,
  capability = 'Notification previews only — full chat history is not accessible.'
): AppInfo {
  return { packageName, name, emoji, storeCategory, categoryLabel: STORE_CATEGORY_LABELS[storeCategory], messaging, capability }
}

export const APPS: AppInfo[] = [
  app('com.whatsapp', 'WhatsApp', '💬', 'messaging', true, 'Incoming via notifications; your replies via accessibility service or manual entry; .txt export import.'),
  app('com.whatsapp.w4b', 'WhatsApp Business', '💼', 'messaging', true),
  app('org.telegram.messenger', 'Telegram', '✈️', 'messaging', true),
  app('org.thunderdog.challegram', 'Telegram X', '✈️', 'messaging', true),
  app('org.signal.android', 'Signal', '🛡️', 'messaging', true),
  app('com.viber.voip', 'Viber', '📞', 'messaging', true),
  app('jp.naver.line.android', 'LINE', '🟢', 'messaging', true),
  app('com.tencent.mm', 'WeChat', '💚', 'messaging', true),
  app('com.skype.raider', 'Skype', '🔷', 'messaging', true),
  app('com.facebook.orca', 'Messenger', '💙', 'social', true),
  app('com.instagram.android', 'Instagram', '📸', 'social', false, 'Message previews where notifications expose them; likes/comments go to Activity.'),
  app('com.snapchat.android', 'Snapchat', '👻', 'social', false),
  app('com.twitter.android', 'X (Twitter)', '𝕏', 'social', false),
  app('com.zhiliaoapp.musically', 'TikTok', '🎵', 'social', false),
  app('com.discord', 'Discord', '🎮', 'social', true),
  app('com.reddit.frontpage', 'Reddit', '👽', 'social', false),
  app('com.badoo.mobile', 'Badoo', '💘', 'dating', false, 'Likes/matches/profile visits classified as Activity, not messages.'),
  app('com.tinder', 'Tinder', '🔥', 'dating', false, 'Likes/matches classified as Activity, not messages.'),
  app('com.bumble.app', 'Bumble', '🐝', 'dating', false),
  app('co.hinge.android', 'Hinge', '💗', 'dating', false),
  app('com.okcupid.okcupid', 'OkCupid', '💞', 'dating', false),
  app('com.pof.android', 'Plenty of Fish', '🐟', 'dating', false),
  app('com.grindr.android', 'Grindr', '🧡', 'dating', false),
  app('com.linkedin.android', 'LinkedIn', '💼', 'professional', true),
  app('com.google.android.apps.chat', 'Google Chat', '💬', 'professional', true),
  app('com.microsoft.teams', 'Microsoft Teams', '🟦', 'professional', true),
  app('com.Slack', 'Slack', '🟣', 'professional', true),
]

/** Social-activity categories used by the Activity feed filter. */
export const CATEGORIES: { id: string; label: string }[] = [
  { id: 'like', label: 'Likes' },
  { id: 'match', label: 'Matches' },
  { id: 'follow', label: 'Follows / friend requests' },
  { id: 'profile_view', label: 'Profile views' },
  { id: 'comment', label: 'Comments' },
  { id: 'mention', label: 'Mentions' },
  { id: 'call', label: 'Calls' },
  { id: 'other', label: 'Other activity' },
]

const byPackage = new Map(APPS.map((a) => [a.packageName, a]))

export function appInfo(pkg: string | null | undefined): AppInfo {
  if (pkg && byPackage.has(pkg)) return byPackage.get(pkg)!
  return {
    packageName: pkg ?? 'unknown',
    name: pkg ? pkg.split('.').pop() ?? pkg : 'Unknown app',
    emoji: '📱',
    storeCategory: 'other',
    categoryLabel: 'Other',
    messaging: true,
    capability: 'Unrecognized app — notifications captured generically.',
  }
}

export function appName(pkg: string | null | undefined, fallback?: string | null): string {
  return fallback || appInfo(pkg).name
}

