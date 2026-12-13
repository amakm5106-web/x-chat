/* Pure helpers for the admin extras (channel toggles, join requests,
   recent actions), kept apart from the component for unit tests. */

/** Burmese label for a channelAdminLogEvent action constructor name. */
export function adminLogLabel(action: string): string {
  const map: Record<string, string> = {
    channelAdminLogEventActionChangeTitle: 'နာမည် ပြောင်းတယ်',
    channelAdminLogEventActionChangeAbout: 'အကြောင်းအရာ (Bio) ပြောင်းတယ်',
    channelAdminLogEventActionChangeUsername: 'Username ပြောင်းတယ်',
    channelAdminLogEventActionChangePhoto: 'ဓာတ်ပုံ ပြောင်းတယ်',
    channelAdminLogEventActionToggleInvites: 'ဖိတ်ခေါ်ခွင့် ပြောင်းတယ်',
    channelAdminLogEventActionToggleSignatures: 'လက်မှတ်ထိုးခြင်း ပြောင်းတယ်',
    channelAdminLogEventActionUpdatePinned: 'Pin ပြောင်းတယ်',
    channelAdminLogEventActionEditMessage: 'မက်ဆေ့ချ် ပြင်တယ်',
    channelAdminLogEventActionDeleteMessage: 'မက်ဆေ့ချ် ဖျက်တယ်',
    channelAdminLogEventActionParticipantJoin: 'အဖွဲ့ဝင် အသစ် ဝင်လာတယ်',
    channelAdminLogEventActionParticipantLeave: 'အဖွဲ့ဝင် ထွက်သွားတယ်',
    channelAdminLogEventActionParticipantInvite: 'အဖွဲ့ဝင် ဖိတ်ခေါ်တယ်',
    channelAdminLogEventActionParticipantToggleBan: 'အဖွဲ့ဝင် ပိတ်ပင်/ဖွင့်တယ်',
    channelAdminLogEventActionParticipantToggleAdmin: 'Admin အခွင့်အရေး ပြောင်းတယ်',
    channelAdminLogEventActionChangeStickerSet: 'Sticker set ပြောင်းတယ်',
    channelAdminLogEventActionTogglePreHistoryHidden: 'အဟောင်းမက်ဆေ့ချ် မြင်ရမှု ပြောင်းတယ်',
    channelAdminLogEventActionDefaultBannedRights: 'ပုံမှန် အခွင့်အရေးများ ပြောင်းတယ်',
    channelAdminLogEventActionStopPoll: 'Poll ရပ်လိုက်တယ်',
    channelAdminLogEventActionChangeLinkedChat: 'ချိတ်ထားတဲ့ chat ပြောင်းတယ်',
    channelAdminLogEventActionChangeLocation: 'တည်နေရာ ပြောင်းတယ်',
    channelAdminLogEventActionToggleSlowMode: 'Slow mode ပြောင်းတယ်',
    channelAdminLogEventActionStartGroupCall: 'Group call စတယ်',
    channelAdminLogEventActionDiscardGroupCall: 'Group call ရပ်တယ်',
    channelAdminLogEventActionParticipantMute: 'အသံပိတ်တယ်',
    channelAdminLogEventActionParticipantUnmute: 'အသံပြန်ဖွင့်တယ်',
    channelAdminLogEventActionToggleGroupCallSetting: 'Group call ဆက်တင် ပြောင်းတယ်',
    channelAdminLogEventActionParticipantJoinByInvite: 'ဖိတ်ခေါ်လင့်ခ်နဲ့ ဝင်လာတယ်',
    channelAdminLogEventActionExportedInviteDelete: 'ဖိတ်ခေါ်လင့်ခ် ဖျက်တယ်',
    channelAdminLogEventActionExportedInviteRevoke: 'ဖိတ်ခေါ်လင့်ခ် ပိတ်တယ်',
    channelAdminLogEventActionExportedInviteEdit: 'ဖိတ်ခေါ်လင့်ခ် ပြင်တယ်',
    channelAdminLogEventActionParticipantVolume: 'အသံပမာဏ ပြောင်းတယ်',
    channelAdminLogEventActionChangeHistoryTTL: 'အလိုအလျောက် ဖျက်ချိန် ပြောင်းတယ်',
    channelAdminLogEventActionParticipantJoinByRequest: 'တောင်းဆိုပြီး ဝင်လာတယ်',
    channelAdminLogEventActionToggleNoForwards: 'ကာကွယ်မှု (forward ပိတ်) ပြောင်းတယ်',
    channelAdminLogEventActionSendMessage: 'မက်ဆေ့ချ် ပို့တယ်',
    channelAdminLogEventActionChangeAvailableReactions: 'Reaction များ ပြောင်းတယ်',
    channelAdminLogEventActionChangeUsernames: 'Username များ ပြောင်းတယ်',
    channelAdminLogEventActionToggleForum: 'Topic (Forum) ပြောင်းတယ်',
    channelAdminLogEventActionCreateTopic: 'Topic အသစ် ဖန်တီးတယ်',
    channelAdminLogEventActionEditTopic: 'Topic ပြင်တယ်',
    channelAdminLogEventActionDeleteTopic: 'Topic ဖျက်တယ်',
    channelAdminLogEventActionPinTopic: 'Topic pin လုပ်တယ်',
    channelAdminLogEventActionToggleAntiSpam: 'Anti-spam ပြောင်းတယ်',
    channelAdminLogEventActionChangePeerColor: 'အရောင် ပြောင်းတယ်',
    channelAdminLogEventActionChangeProfilePeerColor: 'Profile အရောင် ပြောင်းတယ်',
    channelAdminLogEventActionChangeWallpaper: 'Wallpaper ပြောင်းတယ်',
    channelAdminLogEventActionChangeEmojiStatus: 'Emoji status ပြောင်းတယ်',
    channelAdminLogEventActionChangeEmojiStickerSet: 'Emoji sticker set ပြောင်းတယ်',
  }
  return map[action] ?? 'လုပ်ဆောင်ချက် တစ်ခု'
}

export type AdminToggleKey = 'signatures' | 'protect' | 'joinToSend' | 'joinRequest'

/** Which toggles apply: signatures/join-to-send are channel-only,
    protect-content and join-by-request work for groups too. Basic
    groups (no inputPeerChannel) get protect-content only. */
export function adminTogglesFor(chatType: string, isChannelPeer: boolean): AdminToggleKey[] {
  if (chatType === 'channel') return ['signatures', 'protect', 'joinToSend', 'joinRequest']
  if (isChannelPeer) return ['protect', 'joinRequest']
  return ['protect']
}
