import { Fragment, Suspense, lazy, useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { InputMedia, User as TgUser, tl } from '@mtcute/web'
import { Avatar } from './avatar'
import { StoriesRow } from './stories'
import { BottomNav, ComposeMenu, ProfileSheet, type ComposeAction, type NavTab } from './bottomnav'
import { canOpenNavTab, fabScrollStep, isMobileNavWidth, shouldShowFabs, type FabScrollState } from './navcore'
import { AuthAccountSwitcher, draftsKey, recordActiveAccount, hasKnownSession, markKnownSession, clearKnownSession, lastKnownAccountId } from './accounts'
import { VoiceRecorder, type VoiceResult } from './voice'
import { recordingTarget } from './voicecore'
import { forwardTargets, mediaTtlAllowed } from './sheetcore'
import { VideoNoteRecorder, RoundVideoPlayer, type VideoNoteResult } from './videonote'
import type { ScheduleChoice } from './schedule'
import { EmojiStickerGifPicker, GlobalSearchPanel, InChatSearchPanel, PinnedBar, VoiceSearchButton } from './search'
import { AttachSheet, PollCreateSheet, ContactShareSheet } from './attach'
import { PasscodeLock, autoLockMinutes, hasPasscode } from './privacy'
import { idleLockMs, passcodeIdentityChanged, playbackCountsAsActivity } from './passcodecore'
import { alertIncoming, closeNotificationForDeleted, closeNotifications, loadChatNotify, loadNotifyPrefs, setChatMute } from './notify'
import { alertMode, clearableLocalKeys } from './notifycore'
import { TranslateSheet, TranslationBlock, loadTranslateLang } from './extras'
import { clearDownloads } from './downloads'
import { FormatBar, IconBolt, NoWriteBar, SendMicButtons, QuickReplyPanel, QuickReplySheet, SavedFilterBar, SavedTagChips, TagSheet, savedMatch, EMPTY_SAVED_FILTER, type SavedFilter } from './quick'
import { ConfirmSheet, ContextMenu, ForwardPicker, MediaPreviewSheet, PhotoViewer, VIEW_ONCE_TTL } from './overlays'
import { BotCommandPanel, InlineBotPanel, InlineKeyboard, ReplyKeyboard, useBotInfo, type RawBtn } from './bots'
import { SwipeRow, SwipeReply, IconArchive, IconMuteBig, IconPinBig, IconRead, IconSound, IconUnread } from './swipe'
import { FolderManagerSheet, folderMatches, loadCustomFolders, sortFolderDialogs, type CustomFolder } from './folders'
import { shouldShowFolderEmpty, shouldMergeArchived } from './foldercore'
import {
  canFullscreen, exitFullscreen, isIosSafari, isStandalone, requestFullscreen,
  type BeforeInstallPromptEvent,
} from './fullscreen'
import {
  IconAttach, IconBack, IconCheck, IconClock, IconClose, IconEye, IconLock, IconMute,
  IconExpand, IconForward, IconHeart, IconPin, IconQr, IconRefresh, IconSearch, IconSmile, Logo,
  MediaView, PollView, REACTION_EMOJIS, RichText, VoicePlayer, isHeartEmoji, parseFormatting, serviceText,
} from './ui'
import {
  avatarColor,
  createClient,
  errorToBurmese,
  formatClock,
  formatDateTimeLabel,
  formatDialogTime,
  formatMessageTime,
  initials,
  isPasswordNeeded,
  isUnauthorized,
  loadCredentials,
  mediaLabel,
  messagePreview,
  previewText,
  saveCredentialsToBrowser,
  sendErrorToBurmese,
  writeState,
  type ApiCredentials,
  type Message,
  type Peer,
  type TgClient,
  type User,
} from './telegram'
import { toUi, sleep, AuthTimeoutError, callWithTimeout, formatYangon, dateSeparatorLabel, isSameDay, groupedWithPrev, isPersonalDialog, migrateAppearance, sanitizeThemePref, toastDismissMs, isConnDown, connPillLabel, sessionCheckAction, typingLabel, previewSenderPrefix, draftPreview, parseStoredDrafts, serializeDrafts, placeBumpedRow, mergeDialogPage, mergeDialogRefresh, insertDialogRow, archiveToggleAction, readToggleAction, sortMergedDialogs, dialogPageHasMore, reorderAfterPin, DIALOG_PAGE, slowmodeRemainingSec, slowmodeLabel, messageLength, MESSAGE_LIMIT, shouldCancelTyping, type Appearance, type ThemePref, type Phase, type Folder, type DialogItem, type UiMsg } from './appcore'
import { backStack, initBackNav, type BackLayer } from './backnav'
import { normalizePhone, loginPhoneError, normalizeAuthCode, codeComplete, expectedCodeLength, isTextCodeType, normalizeSetupId, maskPhone, codeSentNotice, resendWaitSec, isWrongPasswordError, qrWatchdogMs, withDeadline } from './authcore'
import { EffectSheet, IconSparkle, type PickedEffect } from './effects'
import { parseDeepLinkPath, parseTgLink, rewriteTgLinksInText, tgUrlForLink, xMeCopy, xMeDisplay, type TgLink } from './linkcore'
import { isNetworkSendError, MAX_AUTO_RETRIES, QUEUED_TEXT } from './offline'
import { XsiteRow, PeerBadges, isXsiteUsername } from './xsiterow'
import { ScrollDownButton } from './scrolldown'
import { floatingDateLabel } from './datecore'
import { loadDialogCache, saveDialogCache, clearDialogCache, type CachedRow } from './bootcache'
import { CallOverlay, IconPhone, IconVideoCall, useTelegramCall } from './call'
import { botCommandFilter, draftAfterCaptionCancel, replyForPeer, replyKeyboardKey, restoredDraftAfterFailure, canRestoreComposerContext, isDeletedComposerTarget, shouldClearComposerOverlays, shouldRestoreInlineDraft, toggleFormatMark, sendClearsDraft } from './composercore'
import { ReplyQuote, TempQuote } from './quote'
import { CommentBar, CommentsSheet } from './comments'
import { mediaIdentity } from './mediacore'
import { canPinInChat, canToggleReaction, compactCount, reactionChipKey, reinsertAt, sameMessage, viaBotLabel } from './bubblecore'
import {
  NO_DEFAULT_MUTE, applyMuteSetting, badgeTotal, dialogPeerId, isUnreadRow,
  notifyTarget, reresolveMute, resolveMuted, settingsMuted, type DefaultMute,
} from './mute'

/* Heavy sheets load on first open (keeps first paint / login fast);
   they are also preloaded once the main screen is idle. */
const SettingsSheet = lazy(() => import('./settings').then((m) => ({ default: m.SettingsSheet })))
import type { PageId as SettingsPageId } from './settings'
const NewChatSheet = lazy(() => import('./sheets').then((m) => ({ default: m.NewChatSheet })))
const PeerInfoSheet = lazy(() => import('./sheets').then((m) => ({ default: m.PeerInfoSheet })))
const SchedulePickerSheet = lazy(() => import('./schedule').then((m) => ({ default: m.SchedulePickerSheet })))
const ScheduledListSheet = lazy(() => import('./schedule').then((m) => ({ default: m.ScheduledListSheet })))
const PhoosarTab = lazy(() => import('./phoosar').then((m) => ({ default: m.PhoosarTab })))
const NewsFeed = lazy(() => import('./news').then((m) => ({ default: m.NewsFeed })))

function SheetLoading() {
  return (
    <div className="sheet-backdrop" role="status" aria-label="ဖွင့်နေတယ်" style={{ alignItems: 'center' }}>
      <div className="spinner" aria-hidden="true" />
    </div>
  )
}

/* ---------------- main app ---------------- */
export default function App() {
  const [creds, setCreds] = useState<ApiCredentials | null>(() => loadCredentials())
  const [phase, setPhase] = useState<Phase>(() => (!loadCredentials() ? 'setup' : 'main'))
  const [me, setMe] = useState<User | null>(null)
  const [dialogs, setDialogs] = useState<DialogItem[]>([])
  const [archivedDialogs, setArchivedDialogs] = useState<DialogItem[] | null>(null)
  const [defaultMute, setDefaultMute] = useState<DefaultMute>(NO_DEFAULT_MUTE)
  const defaultMuteRef = useRef<DefaultMute>(NO_DEFAULT_MUTE)
  useEffect(() => {
    defaultMuteRef.current = defaultMute
    setDialogs((prev) => reresolveMute(prev, defaultMute))
    setArchivedDialogs((prev) => (prev ? reresolveMute(prev, defaultMute) : prev))
  }, [defaultMute])
  /* One mute write must land in BOTH lists — updating only the main
     list left archived chats (and peer info opened from them) showing
     the old state, so unmute offered the duration picker again. */
  const applyMuteEverywhere = useCallback((peerId: number, explicit: boolean | null) => {
    setDialogs((prev) => applyMuteSetting(prev, peerId, explicit, defaultMuteRef.current))
    setArchivedDialogs((prev) => (prev ? applyMuteSetting(prev, peerId, explicit, defaultMuteRef.current) : prev))
  }, [])
  const findDialog = useCallback((peerId: number) =>
    dialogs.find((d) => d.peerId === peerId) ?? archivedDialogs?.find((d) => d.peerId === peerId),
  [dialogs, archivedDialogs])
  const [dialogsLoading, setDialogsLoading] = useState(false)
  const [cachedRows, setCachedRows] = useState<CachedRow[]>(() => { const id = hasKnownSession() ? lastKnownAccountId() : 0; return id ? loadDialogCache(id) : [] })
  const [storiesReady, setStoriesReady] = useState(false)
  const storiesTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  /* Chat list pages past the first 100 (older chats were unreachable).
     hasMore per list; loadingMore guards the scroll trigger + button. */
  const [dialogsHasMore, setDialogsHasMore] = useState(false)
  const [archivedHasMore, setArchivedHasMore] = useState(false)
  /* Archived loads separately: sharing dialogsLoading let a slow
     archived fetch clear the main list's spinner (and vice versa),
     and the archived folder flashed its empty state while loading. */
  const [archivedLoading, setArchivedLoading] = useState(false)
  const archivedRunRef = useRef(0)
  const archivedInFlightRef = useRef(false)
  const [loadingMore, setLoadingMore] = useState(false)
  const [moreError, setMoreError] = useState<string | null>(null)
  const loadingMoreRef = useRef(false)
  /* Bumped on logout/enterMain: a load-more page still in flight for
     the previous account must not merge its rows into the new list. */
  const loadMoreRunRef = useRef(0)
  const [folder, setFolder] = useState<Folder>('all')
  const [customFolders, setCustomFolders] = useState<CustomFolder[]>([])
  const foldersRunRef = useRef(0)
  const [folderManagerOpen, setFolderManagerOpen] = useState(false)
  const [selected, setSelected] = useState<Peer | null>(null)
  const [messages, setMessages] = useState<UiMsg[]>([])
  const [historyLoading, setHistoryLoading] = useState(false)
  const [hasMoreHistory, setHasMoreHistory] = useState(false)
  const [search, setSearch] = useState('')
  const [drafts, setDrafts] = useState<Record<number, string>>(() =>
    parseStoredDrafts(localStorage.getItem(draftsKey()), lastKnownAccountId()))
  const [error, setError] = useState<string | null>(null)
  const [notice, setNotice] = useState<string | null>(null)
  const [conn, setConn] = useState<string>('connecting')
  /* Pill/header only show a down state that lasts >1.2s: brief reconnect
     blips used to flash "ချိတ်ဆက်နေတယ်…" on and off. Hiding is instant. */
  const [connShown, setConnShown] = useState<string | null>(null)
  const connDownSinceRef = useRef<number | null>(null)
  useEffect(() => {
    if (!isConnDown(conn)) { connDownSinceRef.current = null; setConnShown(null); return }
    if (connDownSinceRef.current === null) connDownSinceRef.current = Date.now()
    const wait = Math.max(0, 1200 - (Date.now() - connDownSinceRef.current))
    const id = setTimeout(() => setConnShown(conn), wait)
    return () => clearTimeout(id)
  }, [conn])
  const [checkFailed, setCheckFailed] = useState(false)
  const [checkSlow, setCheckSlow] = useState(false)
  const [checkRetry, setCheckRetry] = useState(0)
  const sessionCheckGenRef = useRef(0)
  const [typingMap, setTypingMap] = useState<Record<number, { label: string; until: number }>>({})
  const typingNameRef = useRef<Map<number, string>>(new Map())
  const [statusMap, setStatusMap] = useState<Record<number, { status: string; lastOnline: Date | null }>>({})
  const [readOutMap, setReadOutMap] = useState<Record<number, number>>({})
  const [themePref, setThemePref] = useState<ThemePref>(() => { try { return sanitizeThemePref(localStorage.getItem('xchat-theme')) } catch { return 'auto' } })
  const [appearance, setAppearance] = useState<Appearance>(() => {
    try { return migrateAppearance(JSON.parse(localStorage.getItem('xchat-appearance') ?? '{}')) }
    catch { return migrateAppearance(null) }
  })
  const [sheet, setSheet] = useState<null | 'settings' | 'newchat' | 'peerinfo' | 'profile' | 'phoosar' | 'news'>(null)
  const [commentMsg, setCommentMsg] = useState<Message | null>(null)
  const [senderProfile, setSenderProfile] = useState<Peer | null>(null)
  // Where Settings should start (Profile > Edit lands on the account form,
  // not the Settings list) and which sheet closing the current one returns
  // to (Settings opened from Profile returns there; New Chat opened from
  // Settings returns to Settings) instead of dumping the user on the list.
  const [settingsStart, setSettingsStart] = useState<SettingsPageId>('home')
  const [returnSheet, setReturnSheet] = useState<null | 'profile' | 'settings' | 'news'>(null)
  /* + compose menu + which New Chat section it asked for. Contacts
     opened from Settings/Profile return there via returnSheet;
     opened from News they return to News. */
  const [composeMenuOpen, setComposeMenuOpen] = useState(false)
  const [newChatMode, setNewChatMode] = useState<ComposeAction | 'all'>('all')
  const closeSheet = () => { setSheet(returnSheet); setReturnSheet(null) }
  const [phoosarBadge, setPhoosarBadge] = useState(0)
  const [locked, setLocked] = useState(() => hasPasscode())
  const lockedRef = useRef(locked)
  useEffect(() => { lockedRef.current = locked }, [locked])
  /* Locking withdraws tray notifications too: their preview text
     outlived the lock screen (badge/title already clear). */
  useEffect(() => { if (locked) closeNotifications() }, [locked])
  const hiddenAtRef = useRef<number | null>(null)
  useEffect(() => {
    const onHidden = () => {
      hiddenAtRef.current = Date.now()
      // "ချက်ချင်း" locks as soon as the app leaves the screen, so the
      // app-switcher snapshot does not keep showing chats.
      if (hasPasscode() && autoLockMinutes() === 0) setLocked(true)
    }
    const onShown = () => {
      const hiddenAt = hiddenAtRef.current
      hiddenAtRef.current = null
      if (hiddenAt !== null && hasPasscode()
        && Date.now() - hiddenAt >= autoLockMinutes() * 60000) setLocked(true)
    }
    const onVis = () => {
      if (document.visibilityState === 'hidden') onHidden()
      else onShown()
    }
    document.addEventListener('visibilitychange', onVis)
    // bfcache restore may skip visibilitychange; pagehide/pageshow cover it.
    window.addEventListener('pagehide', onHidden)
    window.addEventListener('pageshow', onShown)
    return () => {
      document.removeEventListener('visibilitychange', onVis)
      window.removeEventListener('pagehide', onHidden)
      window.removeEventListener('pageshow', onShown)
    }
  }, [])
  /* Foreground idle auto-lock: visibility return alone meant a phone
     left open on the desk never re-locked. Any interaction resets it.
     A periodic check (not one long timer) so shortening the delay in
     Settings applies immediately instead of after the old delay. */
  useEffect(() => {
    if (locked) return
    /* Runs even with no passcode yet: the check re-reads hasPasscode()
       every tick, so a passcode first set in Settings (or another tab)
       during this session starts idle-locking without a reload. The
       old early return meant foreground idle lock never engaged until
       the next lock/unlock cycle. */
    let lastActivity = Date.now()
    const onActivity = () => {
      const now = Date.now()
      if (now - lastActivity >= 1000) lastActivity = now
    }
    const check = setInterval(() => {
      if (!hasPasscode()) { lastActivity = Date.now(); return }
      /* Watching/listening (non-looping video/audio) or recording
         counts as activity: locking mid-story/video/voice, or with
         the mic/camera live behind the lock screen, is wrong.
         Looping animated stickers/GIFs do not count. */
      const mediaActive = [...document.querySelectorAll<HTMLMediaElement>('video, audio')]
        .some((m) => playbackCountsAsActivity(m))
        || document.querySelector('.recording-bar, .videonote-sheet') !== null
      if (mediaActive) { lastActivity = Date.now(); return }
      const ms = idleLockMs(autoLockMinutes())
      if (ms !== null && Date.now() - lastActivity >= ms) {
        setLocked(true)
      }
    }, 5000)
    window.addEventListener('pointerdown', onActivity, { passive: true })
    window.addEventListener('keydown', onActivity)
    window.addEventListener('touchstart', onActivity, { passive: true })
    window.addEventListener('wheel', onActivity, { passive: true })
    return () => {
      clearInterval(check)
      window.removeEventListener('pointerdown', onActivity)
      window.removeEventListener('keydown', onActivity)
      window.removeEventListener('touchstart', onActivity)
      window.removeEventListener('wheel', onActivity)
    }
  }, [locked])
  /* Passcode removed in another tab: this tab must not stay locked with
     the nav hidden and no lock UI (locked && hasPasscode() gate).
     Passcode added/changed in another tab: this already-open tab must
     not stay unlocked under the old (or no) PIN. An auto-lock-only
     change keeps the same salt/hash and does not lock other tabs. */
  useEffect(() => {
    const onStorage = (e: StorageEvent) => {
      if (e.key !== 'xchat-passcode') return
      if (!hasPasscode()) setLocked(false)
      else if (passcodeIdentityChanged(e.oldValue, e.newValue)) setLocked(true)
    }
    window.addEventListener('storage', onStorage)
    return () => window.removeEventListener('storage', onStorage)
  }, [])
  const [menu, setMenu] = useState<null | { x: number; y: number; msg?: Message; dialog?: DialogItem }>(null)
  const [fabsHidden, setFabsHidden] = useState(false)
  // Bumped when the already-active bottom-nav tab is re-tapped, so the
  // open sheet (Settings/News/Profile) resets to its root.
  const [navReset, setNavReset] = useState(0)
  const dialogListRef = useRef<HTMLDivElement>(null)
  const fabScrollRef = useRef<FabScrollState>({ last: 0, acc: 0 })
  // Peer info covers the nav without being a tab: keep the indicator on
  // the tab underneath instead of sliding it to Chats and back.
  const lastNavTabRef = useRef<NavTab>('chats')
  const [replyTo, setReplyTo] = useState<Message | null>(null)
  const [editing, setEditing] = useState<Message | null>(null)
  // Edit text lives apart from the persisted per-chat draft: borrowing
  // the draft slot leaked the old message into the chat-list preview
  // ("မပို့ရသေး: …") and a reload mid-edit destroyed the real unsent
  // draft, leaving the edit text behind as a fake draft.
  const [editText, setEditText] = useState('')
  const [forwardMsg, setForwardMsg] = useState<Message | null>(null)
  const [translateMsg, setTranslateMsg] = useState<Message | null>(null)
  const [translateLang, setTranslateLang] = useState<string>(() => loadTranslateLang())
  const [translations, setTranslations] = useState<Record<string, { text: string; lang: string; showOriginal?: boolean }>>({})
  const [translatingKey, setTranslatingKey] = useState<string | null>(null)
  const [photoViewer, setPhotoViewer] = useState<string | null>(null)
  const [emojiOpen, setEmojiOpen] = useState(false)
  const [pendingFile, setPendingFile] = useState<File | null>(null)
  const [pendingCaption, setPendingCaption] = useState('')
  const [pendingSpoiler, setPendingSpoiler] = useState(false)
  const [pendingTtl, setPendingTtl] = useState<number | null>(null)
  const [inChatSearch, setInChatSearch] = useState<string | null>(null)
  const [searchFocused, setSearchFocused] = useState(false)
  // FAB auto-hide must not stick across search/folder/sheet changes:
  // the dialog list unmounts there, so no scroll event would ever
  // bring the FABs back on return.
  useEffect(() => {
    setFabsHidden(false)
    fabScrollRef.current = { last: dialogListRef.current?.scrollTop ?? 0, acc: 0 }
  }, [sheet, searchFocused, folder])
  /* Same trap via chat open/close on mobile: scroll down (FABs hide),
     open a chat, come back — list scrollTop never changed, so no
     scroll event fires and the FABs stayed hidden until a 48px
     scroll-up. Returning to the list shows them again. */
  const selectedIdForFab = selected?.id ?? null
  useEffect(() => {
    if (selectedIdForFab === null) {
      setFabsHidden(false)
      fabScrollRef.current = { last: dialogListRef.current?.scrollTop ?? 0, acc: 0 }
    }
  }, [selectedIdForFab])
  const [highlightMsgId, setHighlightMsgId] = useState<number | null>(null)
  /* Resolved originals for reply quotes whose target is outside the
     loaded history window, keyed `${peerId}:${msgId}`; null = deleted. */
  const [replyCache, setReplyCache] = useState<Record<string, Message | null>>({})
  const replyFetchRef = useRef<Set<string>>(new Set())
  const [viewingOld, setViewingOld] = useState(false)
  const [awayFromBottom, setAwayFromBottom] = useState(false)
  const [floatDate, setFloatDate] = useState<string | null>(null)
  const [newBelow, setNewBelow] = useState(0)
  const [unreadMark, setUnreadMark] = useState<null | { peerId: number; afterId: number; count: number }>(null)
  const searchInputRef = useRef<HTMLInputElement | null>(null)
  const [confirm, setConfirm] = useState<null | { text: string; action: () => void }>(null)
  const [recording, setRecording] = useState(false)
  const [chatFull, setChatFull] = useState<{ peerId: number; linkedChat: Peer | null; slowmodeNext: Date | null } | null>(null)
  const [slowNow, setSlowNow] = useState(() => Date.now())
  const [schedulePicker, setSchedulePicker] = useState<null | 'text' | 'file' | 'voice' | 'videonote'>(null)
  const [videoRecording, setVideoRecording] = useState(false)
  const [noLinkPreview, setNoLinkPreview] = useState(false)
  const [effectOpen, setEffectOpen] = useState(false)
  const [pickedEffect, setPickedEffect] = useState<PickedEffect | null>(null)
  const [attachOpen, setAttachOpen] = useState(false)
  const [quickOpen, setQuickOpen] = useState(false)
  const [formatOpen, setFormatOpen] = useState(false)
  const [composerSel, setComposerSel] = useState(false)
  const [tagMsg, setTagMsg] = useState<Message | null>(null)
  const [savedFilter, setSavedFilter] = useState<SavedFilter>(EMPTY_SAVED_FILTER)
  const [tagVer, setTagVer] = useState(0)
  const [botCmdOpen, setBotCmdOpen] = useState(false)
  // Keyed by chat+message: message ids repeat across chats, so hiding
  // one bot's reply keyboard used to hide another chat's keyboard
  // whose message happened to share the id.
  const [replyKbHiddenFor, setReplyKbHiddenFor] = useState<string | null>(null)
  const [pollOpen, setPollOpen] = useState(false)
  const [contactOpen, setContactOpen] = useState(false)
  const [liveLoc, setLiveLoc] = useState<{ peerId: number; msgId: number; until: number } | null>(null)
  const liveWatchRef = useRef<{ watchId: number; timer: ReturnType<typeof setTimeout>; lastEdit: number } | null>(null)
  const composerRef = useRef<HTMLTextAreaElement | null>(null)
  const [scheduledOpen, setScheduledOpen] = useState(false)
  const [scheduledCounts, setScheduledCounts] = useState<Record<number, number>>({})
  // Bumped on enterMain/logout so a slow count fetch from the previous
  // account cannot paint its badge onto the next account's same peer.
  const scheduledCountRunRef = useRef(0)
  // Peer + reply captured when recording starts. Conversion after
  // stop is async; reading `selected`/`replyTo` at send time sent the
  // recording to whichever chat was open by then (or dropped it).
  type RecordCtx = { peer: Peer; reply: Message | null; accountId: number | null }
  const recordCtxRef = useRef<RecordCtx | null>(null)
  const pendingVoiceRef = useRef<{ result: VoiceResult; ctx: RecordCtx | null } | null>(null)
  const pendingVideoRef = useRef<{ result: VideoNoteResult; ctx: RecordCtx | null } | null>(null)
  const [joinBusy, setJoinBusy] = useState(false)
  const [tgLinkSheet, setTgLinkSheet] = useState<null | {
    url: string; parsed: TgLink; title?: string; meta?: string; busy?: boolean; error?: string
  }>(null)
  /* Generation guard: closing the invite sheet while its preview (or
     a join) was in flight let the late result reopen it, and a slow
     first link overwrote a second link's sheet. Closing bumps the
     generation; only the current one may write the sheet. */
  const tgLinkGenRef = useRef(0)
  const tgJoinBusyRef = useRef(false)
  const closeTgLinkSheet = () => {
    if (tgJoinBusyRef.current) return
    tgLinkGenRef.current++
    setTgLinkSheet(null)
  }
  const [autoFullscreen, setAutoFullscreen] = useState(() => localStorage.getItem('xchat-auto-fullscreen') !== 'off')
  const [isFullscreen, setIsFullscreen] = useState(false)
  const [installEvent, setInstallEvent] = useState<BeforeInstallPromptEvent | null>(null)
  const [installHintDismissed, setInstallHintDismissed] = useState(() => localStorage.getItem('xchat-install-hint') === 'dismissed')
  const autoFsAttemptedRef = useRef(false)

  const [setupId, setSetupId] = useState('')
  const [setupHash, setSetupHash] = useState('')
  const [phone, setPhone] = useState('+95')
  const [code, setCode] = useState('')
  const [password, setPassword] = useState('')
  const [passwordHint, setPasswordHint] = useState<string | null>(null)
  const [showPassword, setShowPassword] = useState(false)
  const [showSetupHash, setShowSetupHash] = useState(false)
  const [sentPhone, setSentPhone] = useState('')
  const [resendAt, setResendAt] = useState<number | null>(null)
  const [resendWait, setResendWait] = useState(0)
  const [canResend, setCanResend] = useState(true)
  const [codeType, setCodeType] = useState<string | null>(null)
  const [codeLength, setCodeLength] = useState(0)
  const [authBusy, setAuthBusy] = useState(false)
  const [authSlow, setAuthSlow] = useState(false)
  const [dialogsError, setDialogsError] = useState<string | null>(null)
  const phoneCodeHashRef = useRef('')
  const hintRunRef = useRef(0)
  const [qrImage, setQrImage] = useState<string | null>(null)
  const [qrExpiresAt, setQrExpiresAt] = useState<number | null>(null)
  const [qrSecondsLeft, setQrSecondsLeft] = useState<number | null>(null)
  const [qrScanned, setQrScanned] = useState(false)
  const [qrFailed, setQrFailed] = useState(false)
  const qrAbortRef = useRef<AbortController | null>(null)
  const qrRunRef = useRef(0)
  const qrActiveRef = useRef(false)
  const qrGenRef = useRef(0)
  const qrRenderFailedRef = useRef(false)

  const clientRef = useRef<TgClient | null>(null)
  const selectedIdRef = useRef<number | null>(null)
  const meIdRef = useRef<number | null>(null)
  const phaseRef = useRef<Phase>(phase)
  const scrollRef = useRef<HTMLDivElement | null>(null)
  const stickBottomRef = useRef(true)
  const loadingOlderRef = useRef(false)
  const hasMoreHistoryRef = useRef(false)
  const pendingPrependRef = useRef<{ peerId: number; prevHeight: number; prevScrollTop: number } | null>(null)
  const loadOlderRef = useRef<(() => Promise<void>) | null>(null)
  const fileInputRef = useRef<HTMLInputElement | null>(null)
  const handlersRef = useRef(false)
  const authRunRef = useRef(0)
  const authBusyRef = useRef(false)
  const authAbortRef = useRef<AbortController | null>(null)
  /* Typed code / 2FA password / hint / sent-to number must not survive
     into the next attempt, account, or the signed-in session. */
  const clearAuthSecrets = useCallback(() => {
    hintRunRef.current += 1
    phoneCodeHashRef.current = ''
    setCode(''); setPassword(''); setPasswordHint(null); setShowPassword(false)
    setSentPhone(''); setResendAt(null); setCanResend(true); setCodeType(null); setCodeLength(0)
  }, [])
  /* Every way out of code/password/QR back to phone login goes through
     here — the on-screen buttons AND hardware Back. Back used to only
     flip the phase: an in-flight code/password attempt stayed current,
     so its late result entered main / yanked the user to the password
     screen / left the phone form busy-disabled, and the phone-code
     hash + resend state survived into the next attempt. */
  const leaveAuthToPhone = useCallback(() => {
    const wasBusy = authBusyRef.current
    authRunRef.current += 1
    authAbortRef.current?.abort(); authAbortRef.current = null
    authBusyRef.current = false; setAuthBusy(false); setAuthSlow(false)
    qrRunRef.current += 1; qrActiveRef.current = false; qrRenderFailedRef.current = false
    qrGenRef.current += 1; qrAbortRef.current?.abort(); qrAbortRef.current = null
    setQrImage(null); setQrExpiresAt(null); setQrSecondsLeft(null); setQrScanned(false); setQrFailed(false)
    clearAuthSecrets()
    setError(null); setPhase('phone')
    setNotice(wasBusy
      ? 'ရပ်လိုက်ပြီ။ တကယ် ဝင်သွားခဲ့ရင် page ကို ပြန်ဖွင့်လိုက်တာနဲ့ chat တွေ တက်လာမယ်။'
      : null)
  }, [clearAuthSecrets])
  const dialogsRunRef = useRef(0)
  const dialogActionBusyRef = useRef<Set<number>>(new Set())
  const sendQueueRef = useRef<Promise<unknown>>(Promise.resolve())
  const messagesRef = useRef<UiMsg[]>([])
  const draftsRef = useRef<Record<number, string>>({})
  const flushingRef = useRef(false)
  // Temp-message keys with a retry already queued/running. The flush
  // guard only lasts 1.5s, so a retry stuck behind a long upload in
  // the send queue could be enqueued again by the next flush (or a
  // manual tap racing it) and the message sent twice.
  const retryInFlightRef = useRef<Set<string>>(new Set())
  const flushQueuedRef = useRef<(() => void) | null>(null)
  const openChatRef = useRef<((peer: Peer) => Promise<void>) | null>(null)
  const typingSentRef = useRef<{ peerId: number; at: number; peer: Peer | null }>({ peerId: 0, at: 0, peer: null })
  const editingRef = useRef(false)
  useEffect(() => { editingRef.current = !!editing }, [editing])
  // Async send/edit failures land after the user may have armed a new
  // edit/reply; these mirrors let them restore without clobbering it.
  const editingMsgRef = useRef<Message | null>(null)
  const replyToRef = useRef<Message | null>(null)
  useEffect(() => { editingMsgRef.current = editing }, [editing])
  useEffect(() => { replyToRef.current = replyTo }, [replyTo])
  const longPressRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  const floatDateTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  const floatDateRafRef = useRef(0)
  const reactBusyRef = useRef<Set<string>>(new Set())
  const pinBusyRef = useRef<Set<string>>(new Set())
  /* Pin/unpin (context menu or pinned bar) must flip the loaded
     bubble's flag too: msg.isPinned reads the raw TL object, which
     nothing updated, so the menu kept offering the old action until
     the chat was reopened. Detail-less events (older dispatchers)
     only refresh the pinned bar. */
  useEffect(() => {
    const onPinned = (e: Event) => {
      const d = (e as CustomEvent<{ chatId?: number; msgId?: number; pinned?: boolean }>).detail
      if (!d || typeof d.chatId !== 'number' || typeof d.pinned !== 'boolean') return
      setMessages((prev) => prev.map((m) => {
        if (!m.msg || m.msg.chat.id !== d.chatId) return m
        if (typeof d.msgId === 'number' && m.msg.id !== d.msgId) return m
        if (m.msg.raw._ === 'message') m.msg.raw.pinned = d.pinned
        return { ...m }
      }))
    }
    window.addEventListener('xchat-pinned-changed', onPinned)
    return () => window.removeEventListener('xchat-pinned-changed', onPinned)
  }, [])
  const chatPaneRef = useRef<HTMLElement | null>(null)
  const edgeSwipeRef = useRef<{ x: number; y: number; dx: number } | null>(null)
  const draft = editing ? editText : selected ? (drafts[selected.id] ?? '') : ''
  const isSaved = !!selected && !!me && selected.id === me.id
  // Per-chat composer state must not leak into the next chat: a
  // link-preview-off toggle or an open bot-command panel from chat A
  // silently applied to chat B's first message.
  useEffect(() => { setSavedFilter(EMPTY_SAVED_FILTER); setPickedEffect(null); setEffectOpen(false); setFormatOpen(false); setComposerSel(false); setAwayFromBottom(false); setNewBelow(0); setFloatDate(null); setNoLinkPreview(false); setBotCmdOpen(false) }, [selected?.id])
  // Cancelling the media preview hands the (edited) caption back as
  // the draft; only dropping the file lost caption edits and brought
  // back the pre-attach text.
  const closePendingFile = () => {
    const id = selectedIdRef.current
    if (id !== null && !editingRef.current) {
      const restored = draftAfterCaptionCancel(pendingCaption)
      setDrafts((prev) => {
        if (!restored) {
          if (!(id in prev)) return prev
          const next = { ...prev }; delete next[id]; return next
        }
        return prev[id] === restored ? prev : { ...prev, [id]: restored }
      })
    }
    setPendingFile(null); setPendingCaption(''); setPendingSpoiler(false); setPendingTtl(null)
  }
  // A selection made before sending stayed "active" after the draft
  // cleared, so the format bar popped up unprompted on the next
  // message's first keystroke.
  useEffect(() => { if (!draft) setComposerSel(false) }, [draft])
  // Composer grows with the draft (up to ~5 lines, then scrolls inside)
  // instead of trapping a long message in a one-line box.
  useEffect(() => {
    const el = composerRef.current
    if (!el) return
    const fit = () => {
      el.style.height = 'auto'
      el.style.height = `${Math.min(el.scrollHeight, 140)}px`
      el.style.overflowY = el.scrollHeight > 140 ? 'auto' : 'hidden'
    }
    fit()
    window.addEventListener('resize', fit)
    return () => window.removeEventListener('resize', fit)
  }, [draft, selected?.id, recording, videoRecording])

  // Slow-mode countdown ticks only while a wait is actually running;
  // at zero the pill clears itself instead of showing a stale time.
  const slowRemaining = chatFull && selected && chatFull.peerId === selected.id
    ? slowmodeRemainingSec(chatFull.slowmodeNext, slowNow) : 0
  useEffect(() => {
    if (!chatFull?.slowmodeNext || chatFull.slowmodeNext.getTime() <= Date.now()) return
    setSlowNow(Date.now())
    const id = setInterval(() => setSlowNow(Date.now()), 500)
    return () => clearInterval(id)
  }, [chatFull?.slowmodeNext])

  // Phone/browser Back: close the topmost open layer first (viewer, menu,
  // sheet, search, chat, tab); at the chat-list root Back exits the app.
  // Each open layer owns one history entry (see backnav.ts). While the
  // passcode lock is up no layers are registered, so Back exits instead
  // of closing things behind the lock; unlocking re-registers them.
  useEffect(() => {
    initBackNav()
    const L: BackLayer[] = []
    const add = (id: string, priority: number, open: boolean, close: () => void) => {
      if (open) L.push({ id: `app:${id}`, priority, close })
    }
    if (!locked) {
      if (phase === 'code' || phase === 'password' || phase === 'qr') {
        add('auth', 10, true, leaveAuthToPhone)
      } else if (phase === 'main') {
        add('chat', 10, !!selected, () => setSelected(null))
        add('search', 30, searchFocused || search.trim().length > 0,
          () => { setSearch(''); setSearchFocused(false); searchInputRef.current?.blur() })
        add('sheet', sheet === 'peerinfo' ? 45 : 20, !!sheet, closeSheet)
        // Sender profile (avatar/name tap in a group) is its own sheet
        // above the chat, not the `sheet` state: without a layer, Back
        // closed the chat underneath it and left the profile floating
        // over the list (nav/FABs hidden), and the next Back exited.
        add('senderprofile', 45, !!senderProfile, () => setSenderProfile(null))
        // Above Settings' own page/menu/search layers (50/55): the folder
        // manager can open on top of Settings and Back must close it first,
        // revealing Settings again. Its draft/confirm layers sit at 60/65.
        add('folders', 58, folderManagerOpen, () => setFolderManagerOpen(false))
        add('inchatsearch', 40, inChatSearch !== null, () => setInChatSearch(null))
        add('scheduled', 45, scheduledOpen, () => setScheduledOpen(false))
        add('emoji', 35, emojiOpen, () => setEmojiOpen(false))
        add('botcmd', 35, botCmdOpen, () => setBotCmdOpen(false))
        add('attach', 60, attachOpen, () => setAttachOpen(false))
        add('quick', 60, quickOpen, () => setQuickOpen(false))
        add('pendingfile', 64, !!pendingFile, closePendingFile)
        add('poll', 65, pollOpen, () => setPollOpen(false))
        add('contact', 65, contactOpen, () => setContactOpen(false))
        add('forward', 65, !!forwardMsg, () => setForwardMsg(null))
        add('tglink', 67, !!tgLinkSheet, closeTgLinkSheet)
        add('translate', 65, !!translateMsg, () => setTranslateMsg(null))
        add('tag', 65, !!tagMsg, () => setTagMsg(null))
        add('effects', 65, effectOpen, () => setEffectOpen(false))
        // Back must drop a pending voice/video recording like the
        // sheet's own close does, not leave it armed in the refs.
        add('schedule', 66, !!schedulePicker, () => {
          setSchedulePicker(null)
          pendingVoiceRef.current = null; pendingVideoRef.current = null
        })
        add('recording', 66, recording, () => setRecording(false))
        add('videorec', 66, videoRecording, () => setVideoRecording(false))
        add('photo', 70, !!photoViewer, () => setPhotoViewer(null))
        add('composemenu', 68, composeMenuOpen, () => setComposeMenuOpen(false))
        add('comments', 66, !!commentMsg, () => setCommentMsg(null))
        add('menu', 80, !!menu, () => setMenu(null))
        add('confirm', 85, !!confirm, () => setConfirm(null))
      }
    }
    backStack.setMany('app:', L)
  }, [locked, phase, selected, search, searchFocused, sheet, returnSheet, senderProfile, folderManagerOpen,
    inChatSearch, scheduledOpen, emojiOpen, botCmdOpen, attachOpen, quickOpen,
    pendingFile, pendingCaption, pollOpen, contactOpen, forwardMsg, translateMsg, tagMsg, effectOpen,
    schedulePicker, recording, videoRecording, photoViewer, menu, confirm, tgLinkSheet, composeMenuOpen, commentMsg, leaveAuthToPhone])

  useEffect(() => {
    try { localStorage.setItem('xchat-appearance', JSON.stringify(appearance)) } catch { /* storage full/blocked: still apply below */ }
    const root = document.documentElement
    root.dataset.accent = appearance.accent
    root.dataset.wallpaper = appearance.wallpaper
    root.style.setProperty('--msg-font-size',
      appearance.fontSize === 'small' ? '15px' : appearance.fontSize === 'large' ? '17.5px' : '16px')
    root.style.setProperty('--bubble-radius',
      appearance.bubble === 'round' ? '24px' : appearance.bubble === 'sharp' ? '10px' : '20px')
  }, [appearance])
  useEffect(() => {
    try { localStorage.setItem('xchat-theme', themePref) } catch { /* still apply theme below */ }
    const mq = window.matchMedia('(prefers-color-scheme: dark)')
    const toMinutes = (v: string) => {
      const [h, m] = v.split(':').map(Number)
      return Number.isFinite(h) && Number.isFinite(m) ? h * 60 + m : null
    }
    const apply = () => {
      let dark = themePref === 'dark' || (themePref === 'auto' && mq.matches)
      if (themePref === 'schedule') {
        const start = toMinutes(appearance.nightStart)
        const end = toMinutes(appearance.nightEnd)
        if (start !== null && end !== null && start !== end) {
          const now = new Date()
          const cur = now.getHours() * 60 + now.getMinutes()
          dark = start < end ? cur >= start && cur < end : cur >= start || cur < end
        }
      }
      document.documentElement.dataset.theme = dark ? 'dark' : 'light'
    }
    apply()
    mq.addEventListener('change', apply)
    const timer = themePref === 'schedule' ? window.setInterval(apply, 30_000) : undefined
    return () => { mq.removeEventListener('change', apply); if (timer) window.clearInterval(timer) }
  }, [themePref, appearance.nightStart, appearance.nightEnd])

  useEffect(() => {
    try { localStorage.setItem('xchat-auto-fullscreen', autoFullscreen ? 'on' : 'off') } catch { /* pref only */ }
  }, [autoFullscreen])
  useEffect(() => {
    const sync = () => setIsFullscreen(!!document.fullscreenElement)
    document.addEventListener('fullscreenchange', sync)
    sync()
    return () => document.removeEventListener('fullscreenchange', sync)
  }, [])
  useEffect(() => {
    if (!autoFullscreen || autoFsAttemptedRef.current || isStandalone() || !canFullscreen()) return
    const go = () => {
      if (autoFsAttemptedRef.current) return
      autoFsAttemptedRef.current = true
      cleanup()
      void requestFullscreen()
    }
    const cleanup = () => {
      window.removeEventListener('pointerdown', go)
      window.removeEventListener('touchend', go)
      window.removeEventListener('keydown', go)
    }
    window.addEventListener('pointerdown', go)
    window.addEventListener('touchend', go)
    window.addEventListener('keydown', go)
    return cleanup
  }, [autoFullscreen])
  useEffect(() => {
    const onPrompt = (e: Event) => { e.preventDefault(); setInstallEvent(e as BeforeInstallPromptEvent) }
    const onInstalled = () => setInstallEvent(null)
    window.addEventListener('beforeinstallprompt', onPrompt)
    window.addEventListener('appinstalled', onInstalled)
    return () => {
      window.removeEventListener('beforeinstallprompt', onPrompt)
      window.removeEventListener('appinstalled', onInstalled)
    }
  }, [])
  // No visualViewport -> --app-height binding: Android browser-chrome
  // show/hide during scroll fired resize constantly, resizing .app and
  // shaking the whole screen / dropping the header (user 2026-12-13).
  // interactive-widget=resizes-content already shrinks the layout
  // viewport for the keyboard, so CSS height:100% is stable + correct.
  const toggleFullscreen = useCallback(async () => {
    if (document.fullscreenElement) await exitFullscreen()
    else await requestFullscreen()
  }, [])
  const installApp = useCallback(async () => {
    if (!installEvent) return
    await installEvent.prompt()
    const choice = await installEvent.userChoice.catch(() => null)
    if (choice?.outcome === 'accepted') setInstallEvent(null)
  }, [installEvent])

  useEffect(() => { phaseRef.current = phase }, [phase])
  useEffect(() => { messagesRef.current = messages }, [messages])
  useEffect(() => { draftsRef.current = drafts }, [drafts])
  useEffect(() => { selectedIdRef.current = selected?.id ?? null }, [selected])
  useEffect(() => { meIdRef.current = me?.id ?? null }, [me])
  /* Persist only while signed in, stamped with the owner: clearing
     the in-memory drafts on logout must not wipe the stored copy a
     same-account return should get back, and a different account
     signing into this slot must never inherit them (parseStoredDrafts
     enforces the owner on read). */
  useEffect(() => {
    const owner = meIdRef.current
    if (!owner) return
    try { localStorage.setItem(draftsKey(), serializeDrafts(drafts, owner)) } catch { /* ignore */ }
  }, [drafts])

  const getClient = useCallback((): TgClient | null => {
    if (!creds) return null
    if (!clientRef.current) clientRef.current = createClient(creds)
    return clientRef.current
  }, [creds])

  /* Telegram 1-to-1 call (signaling + DH + WebRTC media engine). */
  const { callState, startCall, acceptCall, endCall, resetCall, toggleMute, toggleCamera, flipCamera, toggleSpeaker } = useTelegramCall({
    getClient, meIdRef, lockedRef, locked, setNotice,
  })

  /* Resolves false only when THIS fetch failed: the folder manager
     awaits it after save/delete/move so its rows can't be acted on
     stale (move twice = once, re-delete a gone folder), and shows an
     error instead of silently keeping the old list. A superseded run
     resolves true — the newer fetch (or new account) owns the list. */
  const refreshFolders = useCallback((): Promise<boolean> => {
    const c = getClient()
    const accountId = me?.id ?? null
    if (!c || accountId === null) return Promise.resolve(false)
    /* Run + account guard: a slow fetch for the previous account must
       never land its folder tabs on the new account's list. */
    const run = ++foldersRunRef.current
    return loadCustomFolders(c, accountId).then((list) => {
      if (foldersRunRef.current !== run || meIdRef.current !== accountId) return true
      setCustomFolders(list)
      setFolder((prev) => (prev.startsWith('custom:')
        && !list.some((f) => `custom:${f.id}` === prev) ? 'all' : prev))
      return true
    }).catch(() => foldersRunRef.current !== run || meIdRef.current !== accountId)
  }, [getClient, me])
  useEffect(() => { if (phase !== 'main' || !me) return; const t = setTimeout(refreshFolders, 900); return () => clearTimeout(t) }, [phase, me, refreshFolders])
  /* Keep the active folder tab fully on screen: tapping a half-clipped
     tab at the edge (or async custom folders shifting the row) used to
     leave its label cut off. */
  useEffect(() => {
    if (phase !== 'main') return
    const reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches
    document.querySelector('[data-folder-tab].active')
      ?.scrollIntoView({ block: 'nearest', inline: 'nearest', behavior: reduce ? 'auto' : 'smooth' })
  }, [phase, folder, customFolders.length])

  // Preload lazy sheet chunks while idle so the first tap opens instantly.
  useEffect(() => {
    if (phase !== 'main') return
    const t = setTimeout(() => {
      void import('./settings').catch(() => {})
      void import('./sheets').catch(() => {})
      void import('./schedule').catch(() => {})
      void import('./phoosar').catch(() => {})
      void import('./news').catch(() => {})
    }, 2000)
    return () => clearTimeout(t)
  }, [phase])

  const scrollToBottom = useCallback((smooth = false) => {
    const el = scrollRef.current
    if (el) el.scrollTo({ top: el.scrollHeight, behavior: smooth ? 'smooth' : 'auto' })
  }, [])
  // Bars appearing above the composer (format/context) shrink the message
  // pane; if we were stuck to the bottom, stay there instead of leaving
  // the latest message hidden behind the bars.
  useEffect(() => {
    if (stickBottomRef.current) requestAnimationFrame(() => scrollToBottom())
  }, [formatOpen, composerSel, scrollToBottom])

  const setDraft = useCallback((text: string) => {
    // While editing, composer writes go to the edit text only; the
    // persisted draft stays untouched and reappears on cancel/save.
    if (editingRef.current) { setEditText(text); return }
    const id = selectedIdRef.current
    if (id === null) return
    setDrafts((prev) => {
      if (!text) { const next = { ...prev }; delete next[id]; return next }
      return { ...prev, [id]: text }
    })
  }, [])
  const startEdit = (m: Message) => {
    setEditing(m); setReplyTo(null); setEditText(m.text); setMenu(null)
    requestAnimationFrame(() => {
      const el = composerRef.current
      if (el) { el.focus(); el.setSelectionRange(el.value.length, el.value.length) }
    })
  }
  const startReply = (m: Message) => {
    if (editing) setEditing(null)
    setReplyTo(m); setMenu(null)
    composerRef.current?.focus()
  }
  /* Composer overlays capture no peer — their send handlers read the
     selected chat at tap time. A media preview / poll / contact /
     quick-reply / schedule sheet (or a recorder) left open in chat A
     while a notification or deep link opened chat B sent A's file,
     poll or scheduled draft into B; the same leak crossed accounts
     on logout/re-login. Drop them all on chat/account change. The
     media caption returns to its own chat's draft when asked. */
  const clearComposerOverlays = useCallback((
    restore: { peerId: number; caption: string } | null,
  ) => {
    if (restore && !editingRef.current) {
      const restored = draftAfterCaptionCancel(restore.caption)
      setDrafts((prev) => {
        if (!restored) {
          if (!(restore.peerId in prev)) return prev
          const next = { ...prev }; delete next[restore.peerId]; return next
        }
        return prev[restore.peerId] === restored ? prev : { ...prev, [restore.peerId]: restored }
      })
    }
    setPendingFile(null); setPendingCaption(''); setPendingSpoiler(false); setPendingTtl(null)
    setAttachOpen(false); setPollOpen(false); setContactOpen(false)
    setQuickOpen(false); setEffectOpen(false); setSchedulePicker(null)
    pendingVoiceRef.current = null; pendingVideoRef.current = null
    const recPeer = recordCtxRef.current?.peer
    if (recPeer && recPeer.id !== meIdRef.current)
      getClient()?.sendTyping(recPeer, 'cancel').catch(() => {})
    recordCtxRef.current = null
    setRecording(false); setVideoRecording(false)
  }, [getClient])

  const dialogFromTl = useCallback((d: import('@mtcute/web').Dialog): DialogItem => {
    const peer = d.peer
    const kind: DialogItem['kind'] = peer.type === 'user' ? 'personal'
      : peer.chatType === 'channel' ? 'channel' : 'group'
    return {
      peer, peerId: peer.id, name: peer.displayName, username: peer.username,
      unread: d.unreadCount, pinned: d.isPinned,
      muted: resolveMuted(d.isMuted, kind, defaultMuteRef.current), muteExplicit: d.isMuted,
      archived: d.isArchived, manuallyUnread: d.isManuallyUnread, mentions: d.unreadMentionsCount, kind,
      lastReadOut: d.lastReadOutgoing, lastReadIn: d.lastReadIngoing, lastMessage: d.lastMessage,
    }
  }, [])

  const loadDialogs = useCallback(async (client: TgClient) => {
    const run = ++dialogsRunRef.current
    /* Account-level mute defaults (users/groups/channels): chats with
       no per-chat setting follow these. Non-blocking; rows re-resolve
       when they arrive. */
    void (async () => {
      try {
        const now = Math.floor(Date.now() / 1000)
        const [u, g, c] = await Promise.all([
          client.call({ _: 'account.getNotifySettings', peer: { _: 'inputNotifyUsers' } }),
          client.call({ _: 'account.getNotifySettings', peer: { _: 'inputNotifyChats' } }),
          client.call({ _: 'account.getNotifySettings', peer: { _: 'inputNotifyBroadcasts' } }),
        ])
        if (dialogsRunRef.current === run) {
          setDefaultMute({
            personal: settingsMuted(u, now) ?? false,
            group: settingsMuted(g, now) ?? false,
            channel: settingsMuted(c, now) ?? false,
          })
        }
      } catch { /* keep previous defaults */ }
    })()
    setDialogsLoading(true)
    setDialogsError(null)
    const fetchStartedAt = Date.now()
    const applyFresh = (items: DialogItem[]) => {
      const { merged, keptTail } = mergeDialogRefresh(dialogsRef.current, items, fetchStartedAt)
      setDialogs(merged)
      setDialogsHasMore((prev) => (keptTail ? prev : items.length >= 40))
      setDialogsError(null)
      setReadOutMap((prev) => {
        const next = { ...prev }
        items.forEach((i) => { next[i.peerId] = Math.max(next[i.peerId] ?? 0, i.lastReadOut) })
        return next
      })
    }
    const collect = (async (): Promise<DialogItem[]> => {
      const items: DialogItem[] = []
      for await (const d of client.iterDialogs({ limit: 40, archived: 'exclude' })) items.push(dialogFromTl(d))
      return items
    })()
    let timedOut = false
    try {
      const items = await Promise.race([collect, sleep(25000).then(() => { timedOut = true; throw new AuthTimeoutError() })])
      if (dialogsRunRef.current === run) {
        applyFresh(items)
        setMoreError(null)
      }
    } catch (e) {
      if (dialogsRunRef.current !== run) return
      if (timedOut) {
        setDialogsError('Chat စာရင်း တင်တာ ကြာနေတယ်။ ကွန်ရက် စစ်ပြီး ပြန်တင်ကြည့်ပါ။')
        collect.then((items) => {
          if (dialogsRunRef.current === run) applyFresh(items)
        }).catch(() => {})
      } else setDialogsError(errorToBurmese(e))
    } finally {
      if (dialogsRunRef.current === run) setDialogsLoading(false)
    }
  }, [dialogFromTl])

  const loadArchived = useCallback(async () => {
    const client = getClient()
    if (!client || archivedInFlightRef.current) return
    archivedInFlightRef.current = true
    const run = ++archivedRunRef.current
    setArchivedLoading(true)
    try {
      const items: DialogItem[] = []
      for await (const d of client.iterDialogs({ limit: DIALOG_PAGE, archived: 'only' })) items.push(dialogFromTl(d))
      /* A logout/login during the fetch must not land the previous
         account's archived chats in the new session. */
      if (archivedRunRef.current !== run) return
      setArchivedDialogs(items)
      setArchivedHasMore(items.length >= DIALOG_PAGE)
      setReadOutMap((prev) => {
        const next = { ...prev }
        items.forEach((i) => { next[i.peerId] = Math.max(next[i.peerId] ?? 0, i.lastReadOut) })
        return next
      })
      setDialogsError(null)
    } catch (e) {
      if (archivedRunRef.current === run) setDialogsError(errorToBurmese(e))
    } finally {
      archivedInFlightRef.current = false
      if (archivedRunRef.current === run) setArchivedLoading(false)
    }
  }, [getClient, dialogFromTl])

  /* Next page of the main or archived list, anchored on the oldest row
     currently listed. Filtered folders page the underlying list too, so
     the bottom button matters when a filter shows only a few rows. */
  const loadMoreDialogs = useCallback(async (archived: boolean) => {
    const client = getClient()
    if (!client || loadingMoreRef.current) return
    const current = archived ? (archivedRef.current ?? []) : dialogsRef.current
    const anchor = [...current].reverse().find((d) => d.lastMessage)
    if (!anchor?.lastMessage) { if (archived) setArchivedHasMore(false); else setDialogsHasMore(false); return }
    const run = loadMoreRunRef.current
    loadingMoreRef.current = true
    setLoadingMore(true)
    setMoreError(null)
    try {
      const page: DialogItem[] = []
      for await (const d of client.iterDialogs({
        limit: DIALOG_PAGE, archived: archived ? 'only' : 'exclude',
        offsetDate: anchor.lastMessage.date, offsetId: anchor.lastMessage.id,
        offsetPeer: anchor.peer.inputPeer,
      })) page.push(dialogFromTl(d))
      /* Merge onto the LATEST list, not the snapshot from before the
         fetch: realtime bumps, pin/mute/read changes and archive/
         delete during the fetch were overwritten (archived rows
         resurrected) by merging onto the stale snapshot. Rows that
         moved to the other list meanwhile are dropped from the page. */
      /* Logout/login during the fetch: this page belongs to the
         previous account — merging it resurrected their chats in the
         new session (the main list had no guard at all). */
      if (loadMoreRunRef.current !== run) return
      const latest = archived ? archivedRef.current : dialogsRef.current
      if (latest === null) { setArchivedHasMore(false); return }
      const other = archived ? dialogsRef.current : (archivedRef.current ?? [])
      const moved = new Set(other.map((d) => d.peerId))
      const { merged, added } = mergeDialogPage(latest, page.filter((d) => !moved.has(d.peerId)))
      if (archived) { setArchivedDialogs(merged); setArchivedHasMore(dialogPageHasMore(page.length, added)) }
      else { setDialogs(merged); setDialogsHasMore(dialogPageHasMore(page.length, added)) }
      setReadOutMap((prev) => {
        const next = { ...prev }
        page.forEach((i) => { next[i.peerId] = Math.max(next[i.peerId] ?? 0, i.lastReadOut) })
        return next
      })
    } catch (e) {
      if (loadMoreRunRef.current === run) setMoreError(errorToBurmese(e))
    } finally {
      if (loadMoreRunRef.current === run) {
        loadingMoreRef.current = false
        setLoadingMore(false)
      }
    }
  }, [getClient, dialogFromTl])

  const fetchPasswordHint = useCallback((client: TgClient) => {
    const run = ++hintRunRef.current
    setPassword(''); setShowPassword(false); setPasswordHint(null)
    client.getPasswordHint()
      .then((hint) => { if (hintRunRef.current === run) setPasswordHint(hint) })
      .catch(() => {})
  }, [])
  const enterMain = useCallback(async (client: TgClient, user: User) => {
    /* A call (mic/camera/engine/state) from the previous account
       must never carry into this session. Local teardown only:
       discarding with the new account's session would be wrong. */
    await resetCall(false)
    clearAuthSecrets(); setSetupId(''); setSetupHash(''); setShowSetupHash(false)
    setMe(user); recordActiveAccount(user.displayName, user.username, user.phoneNumber, user.id)
    /* Archived chats are fetched lazily and only when null, so a
       previous account's archived list survived logout + login as
       someone else in the same slot. Start every session empty. */
    archivedRunRef.current += 1; archivedInFlightRef.current = false
    setArchivedDialogs(null); setArchivedHasMore(false); setArchivedLoading(false)
    /* Same for the main list and its satellites. Logout cleared most
       of these, but the session-expired path (and any re-login in
       this tab) did not: loadDialogs merged the fresh first page
       onto the previous account's rows, and their typing previews,
       read ticks, load-more state and drafts carried over. Drafts
       come back only for their owner (parseStoredDrafts). */
    loadMoreRunRef.current += 1; loadingMoreRef.current = false
    setDialogs([]); setDialogsHasMore(false); setLoadingMore(false); setMoreError(null)
    setTypingMap({}); typingNameRef.current.clear()
    setStatusMap({}); setReadOutMap({})
    dialogActionBusyRef.current.clear()
    setDrafts(parseStoredDrafts(localStorage.getItem(draftsKey()), user.id))
    /* Same for custom folders: the previous account's folder tabs
       (titles + include ids) must not show/filter for this account
       while the delayed refresh is in flight — or forever if it fails. */
    foldersRunRef.current += 1
    setCustomFolders([]); setFolder('all'); setFolderManagerOpen(false)
    /* Scheduled counts/open sheets are per-account too: a stale badge
       (or an open list for the old account's peer) must not carry over. */
    scheduledCountRunRef.current += 1
    setScheduledCounts({}); setScheduledOpen(false)
    /* Composer sheets/recorders from the previous account must not
       send into this one (their handlers read the selected chat). */
    clearComposerOverlays(null)
    setReplyTo(null); setEditing(null); setEmojiOpen(false)
    /* Download rows name the previous account's files/chats, and a
       failed row's retry would re-fetch that account's file here. */
    clearDownloads()
    /* The ဖူးစာ Like badge is per-account and only refreshes when that
       tab mounts — the previous account's count showed for this one. */
    setPhoosarBadge(0); setSenderProfile(null)
    setError(null); setNotice(null); setAuthBusy(false); setAuthSlow(false)
    setCheckFailed(false); setCheckSlow(false)
    /* Cache-first entry: shell + last-seen rows paint immediately;
       dialogs/stories/folders refresh in the background. Never hold
       the splash waiting for the network. */
    markKnownSession(user.id)
    setCachedRows(loadDialogCache(user.id))
    /* A previous enterMain's timer must not fire into this session:
       quick logout/re-login mounted StoriesRow (and showed the camera
       FAB) well before this session's own delay elapsed. */
    if (storiesTimerRef.current) clearTimeout(storiesTimerRef.current)
    setStoriesReady(false)
    setPhase('main')
    client.setOnline(true).catch(() => {})
    void loadDialogs(client).then(() => {
      setTimeout(() => { if (dialogsRef.current.length >= 40) void loadMoreDialogs(false) }, 700)
    })
    storiesTimerRef.current = setTimeout(() => setStoriesReady(true), 1400)
  }, [loadDialogs, clearAuthSecrets, loadMoreDialogs, clearComposerOverlays, resetCall])

  const beginAuth = useCallback(() => {
    const run = ++authRunRef.current
    const controller = new AbortController()
    authAbortRef.current = controller
    // Synchronous latch: state alone lets a same-tick double submit
    // (Enter + tap) send the code/password twice.
    authBusyRef.current = true
    setAuthBusy(true); setAuthSlow(false)
    return { run, controller, isCurrent: () => authRunRef.current === run }
  }, [])
  const endAuth = useCallback((run: number) => {
    if (authRunRef.current === run) { authBusyRef.current = false; setAuthBusy(false); setAuthSlow(false); authAbortRef.current = null }
  }, [])
  const cancelAuth = leaveAuthToPhone
  /* Session-recovery check after a lost code/password reply: getMe
     takes no abort signal, so bound it — a hung check left the form
     busy-disabled forever behind the cancel button. */
  const recoverSessionUser = useCallback(
    (client: TgClient) => withDeadline(client.getMe().catch(() => null), 15000, null), [])
  /* Phone-login escape from a slow/failed session check: invalidate
     the in-flight check first, or its late unauthorized/password
     verdict would yank the user out of the code screen they just
     opened (or clear the known-session marker under them). */
  const escapeToPhoneLogin = useCallback(() => {
    sessionCheckGenRef.current += 1
    setCheckFailed(false); setCheckSlow(false); setPhase('phone')
  }, [])
  useEffect(() => {
    if (!authBusy) return
    const id = setTimeout(() => setAuthSlow(true), 10000)
    return () => clearTimeout(id)
  }, [authBusy])

  const bumpDialog = useCallback((msg: Message, isOpen: boolean) => {
    /* A message in an archived chat updates the archived row — it must
       not spawn a fresh unmuted row in the main list. */
    if (!dialogsRef.current.some((d) => d.peerId === msg.chat.id)
      && archivedRef.current?.some((d) => d.peerId === msg.chat.id)) {
      setArchivedDialogs((prev) => {
        if (!prev) return prev
        const idx = prev.findIndex((d) => d.peerId === msg.chat.id)
        if (idx === -1) return prev
        const item = { ...prev[idx], lastMessage: msg,
          unread: isOpen ? 0 : prev[idx].unread + (!msg.isOutgoing ? 1 : 0),
          mentions: isOpen ? 0 : prev[idx].mentions + (!msg.isOutgoing && msg.isMention ? 1 : 0) }
        return placeBumpedRow(prev, item, idx)
      })
      return
    }
    setDialogs((prev) => {
      const idx = prev.findIndex((d) => d.peerId === msg.chat.id)
      if (idx === -1) {
        if (phaseRef.current !== 'main') return prev
        const kind: DialogItem['kind'] = msg.chat.type === 'user' ? 'personal'
          : msg.chat.chatType === 'channel' ? 'channel' : 'group'
        /* Below the pinned section, like every other unpinned row —
           prepending put a brand-new chat above all pinned chats. */
        return insertDialogRow(prev, {
          peer: msg.chat, peerId: msg.chat.id, name: msg.chat.displayName, username: msg.chat.username,
          unread: !msg.isOutgoing && !isOpen ? 1 : 0, pinned: false,
          muted: resolveMuted(null, kind, defaultMuteRef.current), muteExplicit: null, archived: false,
          manuallyUnread: false, mentions: !msg.isOutgoing && msg.isMention && !isOpen ? 1 : 0, kind, lastReadOut: 0, lastReadIn: 0, lastMessage: msg,
        })
      }
      const item = { ...prev[idx], lastMessage: msg }
      if (!msg.isOutgoing && !isOpen) { item.unread += 1; if (msg.isMention) item.mentions += 1 }
      if (isOpen) { item.unread = 0; item.mentions = 0 }
      return placeBumpedRow(prev, item, idx)
    })
  }, [])

  /* realtime updates */
  useEffect(() => {
    const client = getClient()
    if (!client || handlersRef.current) return
    handlersRef.current = true
    client.onConnectionState.add((s) => setConn(s))
    client.onNewMessage.add((msg) => {
      if (phaseRef.current !== 'main' && phaseRef.current !== 'entering') return
      const isOpen = selectedIdRef.current === msg.chat.id
      // While passcode-locked the open chat is not really being read:
      // keep its unread count, send no alert, mark nothing read.
      const isOpenVisible = isOpen && !lockedRef.current
      bumpDialog(msg, isOpenVisible)
      if (!lockedRef.current && !msg.isOutgoing && (!isOpen || document.visibilityState !== 'visible' || !document.hasFocus())) {
        const inMain = dialogsRef.current.find((d) => d.peerId === msg.chat.id)
        const dlg = inMain ?? archivedRef.current?.find((d) => d.peerId === msg.chat.id)
        const kind: DialogItem['kind'] = msg.chat.type === 'user' ? 'personal'
          : msg.chat.chatType === 'channel' ? 'channel' : 'group'
        const mode = alertMode({
          isSilent: msg.isSilent, isMention: msg.isMention,
          dialogMuted: dlg ? dlg.muted : null,
          archived: !inMain && !!dlg,
          defaultMuted: defaultMuteRef.current[kind],
        })
        if (mode !== 'none') {
          alertIncoming({
            prefs: loadNotifyPrefs(),
            chat: loadChatNotify(msg.chat.id, meIdRef.current),
            title: msg.chat.displayName,
            body: previewSenderPrefix({ kind, senderName: msg.sender?.displayName, senderId: msg.sender?.id, peerId: msg.chat.id })
              + (messagePreview(msg) || 'မက်ဆေ့ချ် အသစ်'),
            tag: `xchat-${msg.chat.id}`,
            quiet: mode === 'silent',
            chatId: msg.chat.id, msgId: msg.id,
            isChannel: msg.chat.type === 'chat'
              && (msg.chat.chatType === 'channel' || msg.chat.chatType === 'supergroup'
                || msg.chat.chatType === 'gigagroup'),
            /* A notification left over from a previous account (logout/
               login in the same tab) must not open that peer id in the
               new account. */
            onClick: (() => {
              const acct = meIdRef.current
              return () => { if (meIdRef.current === acct) void openChatRef.current?.(msg.chat) }
            })(),
          })
        }
      }
      if (isOpen) {
        if (!msg.isOutgoing && !stickBottomRef.current
          && !messagesRef.current.some((m) => m.msg?.id === msg.id))
          setNewBelow((c) => c + 1)
        setMessages((prev) => {
          if (prev.some((m) => m.msg?.id === msg.id)) return prev
          // dedupe optimistic echo (sent from another device / dispatch)
          if (msg.isOutgoing) {
            const tIdx = prev.findIndex((m) => m.status === 'sending' && m.text === (msg.text ?? ''))
            if (tIdx !== -1) {
              const next = [...prev]; next[tIdx] = toUi(msg); return next
            }
          }
          return [...prev, toUi(msg)]
        })
        if (!msg.isOutgoing && !lockedRef.current) client.readHistory(msg.chat).catch(() => {})
      }
    })
    client.onEditMessage.add((msg) => {
      if (selectedIdRef.current === msg.chat.id) {
        setMessages((prev) => prev.map((m) => (m.msg?.id === msg.id ? toUi(msg) : m)))
      }
      const applyEdit = (list: DialogItem[]) => list.map((d) => (d.lastMessage?.id === msg.id && d.peerId === msg.chat.id ? { ...d, lastMessage: msg } : d))
      setDialogs(applyEdit)
      setArchivedDialogs((prev) => (prev ? applyEdit(prev) : prev))
    })
    client.onDeleteMessage.add((upd) => {
      const ids = new Set(upd.messageIds)
      closeNotificationForDeleted(ids, upd.channelId)
      // A deleted edit/reply target left armed: edit-save then failed
      // and re-armed itself forever, replies quoted a gone message.
      const ed = editingMsgRef.current
      if (isDeletedComposerTarget(ed && { id: ed.id, chatId: ed.chat.id }, ids, upd.channelId)) setEditing(null)
      const rp = replyToRef.current
      if (isDeletedComposerTarget(rp && { id: rp.id, chatId: rp.chat.id }, ids, upd.channelId)) setReplyTo(null)
      setMessages((prev) => prev.filter((m) => !m.msg || !ids.has(m.msg.id) || (upd.channelId !== null && m.msg.chat.id !== upd.channelId)))
      // Chat-list preview must not keep showing a deleted message.
      const affected = [...dialogsRef.current, ...(archivedRef.current ?? [])].filter((d, i, all) =>
        d.lastMessage && ids.has(d.lastMessage.id)
        && (upd.channelId === null || d.peerId === upd.channelId)
        && all.findIndex((x) => x.peerId === d.peerId) === i)
      affected.forEach((d) => {
        client.getHistory(d.peer, { limit: 10 })
          .then((h) => {
            const prevMsg = h.find((m) => !ids.has(m.id)) ?? null
            /* Only while the row still previews a deleted message: a
               newer message may have bumped it during this fetch, and
               overwriting reverted the preview/time to the older one. */
            const apply = (list: DialogItem[]) => list.map((x) =>
              x.peerId === d.peerId && x.lastMessage && ids.has(x.lastMessage.id)
                ? { ...x, lastMessage: prevMsg } : x)
            setDialogs(apply)
            setArchivedDialogs((prev) => (prev ? apply(prev) : prev))
          })
          .catch(() => {
            const clear = (list: DialogItem[]) => list.map((x) =>
              x.peerId === d.peerId && x.lastMessage && ids.has(x.lastMessage.id)
                ? { ...x, lastMessage: null } : x)
            setDialogs(clear)
            setArchivedDialogs((prev) => (prev ? clear(prev) : prev))
          })
      })
    })
    client.onHistoryRead.add((upd) => {
      if (upd.isOutbox) {
        setReadOutMap((prev) => ({ ...prev, [upd.chatId]: Math.max(prev[upd.chatId] ?? 0, upd.maxReadId) }))
        const seen = (list: DialogItem[]) => list.map((d) =>
          (d.peerId === upd.chatId ? { ...d, lastReadOut: Math.max(d.lastReadOut, upd.maxReadId) } : d))
        setDialogs(seen)
        setArchivedDialogs((prev) => (prev ? seen(prev) : prev))
      } else {
        /* Reading on another device also clears the manual-unread
           dot; leaving it kept the row bold with a • badge forever. */
        if (upd.unreadCount === 0) closeNotifications(`xchat-${upd.chatId}`)
        const sync = (list: DialogItem[]) => list.map((d) => (d.peerId === upd.chatId ? { ...d, unread: upd.unreadCount, mentions: upd.unreadCount === 0 ? 0 : d.mentions, manuallyUnread: upd.unreadCount === 0 ? false : d.manuallyUnread } : d))
        setDialogs(sync)
        setArchivedDialogs((prev) => (prev ? sync(prev) : prev))
      }
    })
    client.onUserTyping.add((upd) => {
      if (upd.userId === meIdRef.current) return
      const isGroup = upd.chatId !== upd.userId
      const known = typingNameRef.current.get(upd.userId)
        ?? dialogsRef.current.find((d) => d.peerId === upd.userId)?.name
        ?? archivedRef.current?.find((d) => d.peerId === upd.userId)?.name
      const label = typingLabel(upd.status, known, isGroup)
      if (!label) {
        // cancel / seen / draft-stop: clear now, not after 6s of "typing…"
        setTypingMap((prev) => {
          if (!prev[upd.chatId]) return prev
          const next = { ...prev }; delete next[upd.chatId]; return next
        })
        return
      }
      const until = Date.now() + 6000
      setTypingMap((prev) => ({ ...prev, [upd.chatId]: { label, until } }))
      if (isGroup && !known) {
        // Name the group typist; cache it and patch the label if still live.
        client.getPeer(upd.userId as never).then((peer) => {
          typingNameRef.current.set(upd.userId, peer.displayName)
          setTypingMap((prev) => {
            const cur = prev[upd.chatId]
            if (!cur || cur.until <= Date.now()) return prev
            return { ...prev, [upd.chatId]: { ...cur, label: typingLabel(upd.status, peer.displayName, true) ?? cur.label } }
          })
        }).catch(() => {})
      }
      setTimeout(() => {
        setTypingMap((prev) => {
          if ((prev[upd.chatId]?.until ?? 0) > Date.now()) return prev
          const next = { ...prev }; delete next[upd.chatId]; return next
        })
      }, 6500)
    })
    client.onRawUpdate.add(({ update }) => {
      if (update._ === 'updateNotifySettings') {
        const target = notifyTarget(update.peer)
        const explicit = settingsMuted(update.notifySettings, Math.floor(Date.now() / 1000))
        if (target?.type === 'peer') {
          applyMuteEverywhere(target.peerId, explicit)
          /* Muted on another device: withdraw the tray notification
             here too, not just future alerts. */
          if (explicit) closeNotifications(`xchat-${target.peerId}`)
        }
        else if (target?.type === 'default') {
          setDefaultMute((prev) => ({ ...prev, [target.kind]: explicit ?? false }))
        }
      } else if (update._ === 'updateDialogUnreadMark') {
        const peerId = dialogPeerId(update.peer)
        if (peerId !== null) {
          const mark = (list: DialogItem[]) => list.map((d) =>
            (d.peerId === peerId ? { ...d, manuallyUnread: !!update.unread } : d))
          setDialogs(mark)
          setArchivedDialogs((prev) => (prev ? mark(prev) : prev))
        }
      }
    })
    client.onUserStatusUpdate.add((upd) => {
      setStatusMap((prev) => ({ ...prev, [upd.userId]: { status: upd.status, lastOnline: upd.lastOnline } }))
    })
  }, [getClient, bumpDialog, applyMuteEverywhere])
  const dialogsRef = useRef<DialogItem[]>([])
  useEffect(() => { dialogsRef.current = dialogs }, [dialogs])
  useEffect(() => {
    if (!me || dialogs.length === 0) return
    const t = setTimeout(() => saveDialogCache(me.id, dialogs.map((d) => ({
      peerId: d.peerId, name: d.peerId === me.id ? 'သိမ်းထားတဲ့စာများ' : d.name,
      unread: d.unread, pinned: d.pinned, muted: d.muted, mentions: d.mentions,
      preview: previewSenderPrefix({ kind: d.kind, isOutgoing: d.lastMessage?.isOutgoing, senderName: d.lastMessage?.sender?.displayName, senderId: d.lastMessage?.sender?.id, peerId: d.peerId }) + messagePreview(d.lastMessage),
      date: d.lastMessage?.date instanceof Date ? d.lastMessage.date.getTime() : 0,
    }))), 400)
    return () => clearTimeout(t)
  }, [dialogs, me])
  const archivedRef = useRef<DialogItem[] | null>(null)
  useEffect(() => { archivedRef.current = archivedDialogs }, [archivedDialogs])
  useEffect(() => {
    const total = locked ? 0 : badgeTotal(dialogs)
    document.title = total > 0 ? `(${total > 99 ? '99+' : total}) X Chat` : 'X Chat'
    const nav = navigator as Navigator & {
      setAppBadge?: (n?: number) => Promise<void>
      clearAppBadge?: () => Promise<void>
    }
    if (total > 0) nav.setAppBadge?.(total).catch(() => {})
    else nav.clearAppBadge?.().catch(() => {})
  }, [dialogs, locked])

  /* Splash hard cap: never block on session/connect. After 1.2s show
     the app shell (cached rows or skeletons + connecting pill) while
     the session check keeps running in the background (the effect
     below also runs in phase 'main' while me is null). */
  useEffect(() => {
    if (phase !== 'checking' && phase !== 'entering') return
    const id = setTimeout(() => setPhase('main'), 1200)
    return () => clearTimeout(id)
  }, [phase])

  /* check existing session: transient failures retry on the splash
     instead of flashing the phone login form at a signed-in user */
  useEffect(() => {
    if (!creds || !(phase === 'main' && !me)) return
    const client = getClient()
    if (!client) return
    let cancelled = false
    const gen = ++sessionCheckGenRef.current
    const isLive = () => !cancelled && sessionCheckGenRef.current === gen
    const slowId = setTimeout(() => { if (isLive()) setCheckSlow(true) }, 6000)
    ;(async () => {
      for (let failures = 1; ; failures++) {
        try {
          const user = await Promise.race([
            client.getMe(),
            new Promise<never>((_, reject) => setTimeout(() => reject(new Error('timeout')), 6000)),
          ])
          if (!isLive()) return
          await client.notifyLoggedIn(user.raw)
          await enterMain(client, user)
          return
        } catch (e) {
          if (!isLive()) return
          const kind = isPasswordNeeded(e) ? 'password'
            : isUnauthorized(e) ? 'unauthorized' : 'transient'
          const action = sessionCheckAction(kind, failures)
          if (action === 'password') {
            setPhase('password')
            fetchPasswordHint(client)
            return
          }
          if (action === 'phone') { setCachedRows([]); clearKnownSession(); setNotice('အကောင့် သက်တမ်းကုန်သွားလို့ ပြန်ဝင်ပေးပါ။'); setPhase('phone'); return }
          if (action === 'wait-retry') { setCheckFailed(true); return }
          await sleep(Math.min(failures * 800, 3200))
          if (!isLive()) return
        }
      }
    })().finally(() => clearTimeout(slowId))
    return () => { cancelled = true; clearTimeout(slowId) }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [creds, checkRetry])

  useEffect(() => {
    const el = scrollRef.current
    const pending = pendingPrependRef.current
    if (pending && el && selectedIdRef.current === pending.peerId) {
      /* Older page was prepended: shift scroll by exactly the height the
         new rows added so the message the user was reading stays put.
         Runs post-commit, unlike a bare requestAnimationFrame which can
         fire before React renders and measure the old height. */
      pendingPrependRef.current = null
      el.scrollTop = pending.prevScrollTop + (el.scrollHeight - pending.prevHeight)
      /* Short page / tall screen: still near the top, keep paging. */
      if (el.scrollTop < 240 && hasMoreHistoryRef.current && !loadingOlderRef.current)
        void loadOlderRef.current?.()
      return
    }
    if (stickBottomRef.current) scrollToBottom()
    /* Content shorter than the viewport never fires a scroll event, so
       older history would be unreachable — page once to fill it. */
    else if (el && hasMoreHistoryRef.current && !loadingOlderRef.current
      && messages.length > 0 && el.scrollHeight <= el.clientHeight + 80)
      void loadOlderRef.current?.()
  }, [messages, scrollToBottom])
  useEffect(() => {
    if (phase !== 'main' || (!notice && !error)) return
    const id = setTimeout(() => { setNotice(null); setError(null) }, toastDismissMs(!!error))
    return () => clearTimeout(id)
  }, [phase, notice, error])
  useEffect(() => {
    const close = () => setMenu(null)
    window.addEventListener('click', close)
    return () => window.removeEventListener('click', close)
  }, [])

  /* ---------- auth actions ---------- */
  const submitSetup = (e: React.FormEvent) => {
    e.preventDefault()
    const id = Number(normalizeSetupId(setupId)); const hash = setupHash.trim()
    if (!Number.isSafeInteger(id) || id <= 0 || !hash) { setError('အချက်အလက် နှစ်ခုလုံး မှန်မှန်ထည့်ပါ။'); return }
    try { saveCredentialsToBrowser(id, hash) } catch {
      setError('ဒီ device မှာ သိမ်းလို့မရဘူး။ Browser storage ပြည့်နေတာ (သို့) ပိတ်ထားတာ ဖြစ်နိုင်တယ်။ နေရာလွတ်ပြီး ထပ်စမ်းပါ။')
      return
    }
    setSetupId(''); setSetupHash(''); setShowSetupHash(false)
    setError(null); setCreds({ apiId: id, apiHash: hash, source: 'browser' }); setPhase('main')
  }
  const submitPhone = async (e: React.FormEvent) => {
    e.preventDefault()
    const client = getClient()
    if (!client || authBusyRef.current) return
    const normalized = normalizePhone(phone)
    const invalid = loginPhoneError(phone)
    if (invalid) { setError(invalid); return }
    const attempt = beginAuth(); setError(null); setNotice(null)
    try {
      const res = await callWithTimeout(attempt.controller, 45000, (signal) =>
        client.sendCode({ phone: normalized, abortSignal: signal }))
      if (!attempt.isCurrent()) return
      if (res instanceof TgUser) { await enterMain(client, res); return }
      phoneCodeHashRef.current = res.phoneCodeHash
      setPhone(normalized); setSentPhone(normalized)
      setCanResend(res.nextType !== 'none'); setCodeType(res.type); setCodeLength(res.length)
      // Server timeout is the resend delay; absent/0 still gets a
      // cooldown so a double-tap cannot flood the number.
      setResendAt(Date.now() + (res.timeout > 0 ? res.timeout : 60) * 1000)
      setCode(''); setPhase('code')
      setNotice(codeSentNotice(res.type))
    } catch (err) {
      if (!attempt.isCurrent()) return
      if (isPasswordNeeded(err)) { setPhase('password'); fetchPasswordHint(client) }
      else setError(errorToBurmese(err) + ' QR နဲ့ ဝင်တာလည်း စမ်းကြည့်ပါ။')
    } finally { endAuth(attempt.run) }
  }
  const resendCode = async () => {
    const client = getClient()
    if (!client || authBusyRef.current || !canResend || resendWaitSec(resendAt, Date.now()) > 0) return
    const attempt = beginAuth(); setError(null)
    try {
      const res = await callWithTimeout(attempt.controller, 45000, (signal) =>
        client.resendCode({ phone: sentPhone || normalizePhone(phone), phoneCodeHash: phoneCodeHashRef.current, abortSignal: signal }))
      if (!attempt.isCurrent()) return
      phoneCodeHashRef.current = res.phoneCodeHash
      setCanResend(res.nextType !== 'none'); setCodeType(res.type); setCodeLength(res.length)
      setResendAt(Date.now() + (res.timeout > 0 ? res.timeout : 60) * 1000)
      setCode('')
      setNotice(codeSentNotice(res.type))
    } catch (err) {
      if (!attempt.isCurrent()) return
      if (isPasswordNeeded(err)) { setPhase('password'); setNotice(null); fetchPasswordHint(client) }
      else setError(errorToBurmese(err))
    } finally { endAuth(attempt.run) }
  }
  useEffect(() => {
    if (phase !== 'code' || resendAt === null) { setResendWait(0); return }
    const tick = () => setResendWait(resendWaitSec(resendAt, Date.now()))
    tick()
    const id = setInterval(tick, 500)
    return () => clearInterval(id)
  }, [phase, resendAt])
  const submitCode = async (e: React.FormEvent) => {
    e.preventDefault()
    const client = getClient()
    if (!client || authBusyRef.current) return
    if (!codeComplete(code, codeType, codeLength)) {
      const expected = expectedCodeLength(codeType, codeLength)
      setError(expected ? `ကုဒ်က ဂဏန်း ${expected} လုံး ဖြစ်ရမယ်။ အပြည့်အစုံ ထည့်ပါ။` : 'အတည်ပြုကုဒ် ထည့်ပါ။')
      return
    }
    if (!phoneCodeHashRef.current) {
      setError('ကုဒ် အတည်ပြုချက် ပျောက်သွားတယ်။ ကုဒ်အသစ် ပြန်တောင်းပြီး ထည့်ပါ။')
      setPhase('phone'); return
    }
    const attempt = beginAuth(); setError(null)
    try {
      const user = await callWithTimeout(attempt.controller, 60000, (signal) =>
        client.signIn({ phone: sentPhone || normalizePhone(phone), phoneCodeHash: phoneCodeHashRef.current, phoneCode: isTextCodeType(codeType) ? code.trim() : code, abortSignal: signal }))
      if (!attempt.isCurrent()) return
      await enterMain(client, user)
    } catch (err) {
      if (!attempt.isCurrent()) return
      if (isPasswordNeeded(err)) { setPhase('password'); setNotice(null); fetchPasswordHint(client) }
      else {
        /* The server may have accepted the code but the reply was
           lost (timeout/network) — the code is then consumed and a
           retry would falsely say "wrong code". Check the session
           first; only show the error if not actually signed in. */
        const me = await recoverSessionUser(client)
        if (!attempt.isCurrent()) return
        if (me) { await enterMain(client, me); return }
        setError(errorToBurmese(err))
      }
    } finally { endAuth(attempt.run) }
  }
  const submitPassword = async (e: React.FormEvent) => {
    e.preventDefault()
    const client = getClient()
    if (!client || authBusyRef.current || !password) return
    const attempt = beginAuth(); setError(null)
    try {
      const user = await callWithTimeout(attempt.controller, 45000, (signal) =>
        client.checkPassword({ password, abortSignal: signal }))
      if (!attempt.isCurrent()) return
      setPassword(''); setShowPassword(false)
      await enterMain(client, user)
    } catch (err) {
      if (!attempt.isCurrent()) return
      setShowPassword(false)
      if (isWrongPasswordError(err)) {
        setPassword('')
        setError(errorToBurmese(err))
      } else {
        /* Timeout/network: the server may have accepted the password
           but the reply was lost — check the session before asking
           the user to retype (same guard submitCode already has).
           Keep the typed password for a transient failure retry. */
        const me = await recoverSessionUser(client)
        if (!attempt.isCurrent()) return
        if (me) { setPassword(''); await enterMain(client, me); return }
        setError(errorToBurmese(err))
      }
    } finally { endAuth(attempt.run) }
  }

  const cancelQrLogin = useCallback(() => {
    qrRunRef.current += 1
    qrActiveRef.current = false
    qrRenderFailedRef.current = false
    qrGenRef.current += 1
    qrAbortRef.current?.abort(); qrAbortRef.current = null
    setQrImage(null); setQrExpiresAt(null); setQrSecondsLeft(null); setQrScanned(false); setQrFailed(false)
  }, [])
  const startQrLogin = useCallback(async () => {
    const client = getClient()
    // Double-tap on retry must not restart a login already running
    // (a render-failed QR is the one restartable state).
    if (!client || (qrActiveRef.current && !qrRenderFailedRef.current)) return
    cancelQrLogin()
    qrActiveRef.current = true
    const run = qrRunRef.current
    const controller = new AbortController()
    qrAbortRef.current = controller
    const isCurrent = () => qrRunRef.current === run
    let scannedTimer: ReturnType<typeof setTimeout> | null = null
    let watchdogTimer: ReturnType<typeof setTimeout> | null = null
    let completionTimedOut = false
    /* A stalled first QR / expired-QR refresh used to sit on the
       loading text forever (no retry, only Back). Declare it failed
       so the retry button appears; invalidating the run first means
       a late signInQr result cannot enter main behind the error. */
    const armWatchdog = (expiresAtMs: number | null) => {
      if (watchdogTimer) clearTimeout(watchdogTimer)
      watchdogTimer = setTimeout(() => {
        if (!isCurrent()) return
        cancelQrLogin()
        setQrFailed(true)
        setError('QR အသစ် ထုတ်တာ ကြာနေလို့ ရပ်လိုက်တယ်။ QR အသစ် ပြန်ထုတ်ပြီး scan လုပ်ပါ။')
      }, qrWatchdogMs(expiresAtMs, Date.now()))
    }
    const clearTimers = () => {
      if (scannedTimer) clearTimeout(scannedTimer)
      if (watchdogTimer) clearTimeout(watchdogTimer)
    }
    setError(null); setNotice(null); setPhase('qr')
    armWatchdog(null)
    try {
      const user = await client.signInQr({
        abortSignal: controller.signal,
        onUrlUpdated: (url, expires) => {
          if (!isCurrent()) return
          if (scannedTimer) { clearTimeout(scannedTimer); scannedTimer = null }
          armWatchdog(expires.getTime())
          setQrScanned(false); setQrFailed(false); qrRenderFailedRef.current = false; setQrExpiresAt(expires.getTime()); setQrImage(null); setQrSecondsLeft(null)
          // Only the latest URL may paint: a slow render of the
          // previous QR must not overwrite the refreshed one.
          const gen = ++qrGenRef.current
          const isLatest = () => isCurrent() && qrGenRef.current === gen
          import('qrcode')
            .then((m) => m.default.toDataURL(url, { width: 528, margin: 2, errorCorrectionLevel: 'M' }))
            .then((dataUrl) => { if (isLatest()) setQrImage(dataUrl) })
            .catch(() => { if (isLatest()) { setQrFailed(true); qrRenderFailedRef.current = true; setQrImage(null); setError('QR code ထုတ်လို့မရဘူး။ ထပ်စမ်းကြည့်ပါ။') } })
        },
        onQrScanned: () => {
          if (!isCurrent()) return
          if (watchdogTimer) { clearTimeout(watchdogTimer); watchdogTimer = null }
          setQrScanned(true)
          if (scannedTimer) clearTimeout(scannedTimer)
          scannedTimer = setTimeout(() => { completionTimedOut = true; controller.abort() }, 45000)
        },
      })
      clearTimers()
      if (!isCurrent()) return
      cancelQrLogin()
      await enterMain(client, user)
    } catch (err) {
      clearTimers()
      if (!isCurrent()) return
      if (completionTimedOut) {
        qrActiveRef.current = false
        setQrFailed(true); setQrScanned(false); setQrImage(null); setQrExpiresAt(null)
        setError('QR scan ပြီးပေမဲ့ login မပြီးဘဲ ကြာနေလို့ ရပ်လိုက်တယ်။ QR အသစ် ပြန်ထုတ်ပြီး ထပ် scan လုပ်ပါ။')
        return
      }
      if (isPasswordNeeded(err)) {
        cancelQrLogin(); setPhase('password')
        setNotice('QR scan အောင်မြင်တယ်။ နှစ်ဆင့်ခံ လုံခြုံရေး password ထပ်လိုတယ်။')
        fetchPasswordHint(client)
      } else {
        qrActiveRef.current = false
        setQrFailed(true); setQrScanned(false); setQrImage(null); setQrExpiresAt(null); setError(errorToBurmese(err))
      }
    }
  }, [getClient, cancelQrLogin, enterMain, fetchPasswordHint])
  const backToPhoneLogin = leaveAuthToPhone
  useEffect(() => {
    if (phase !== 'qr' || qrExpiresAt === null) return
    const tick = () => setQrSecondsLeft(Math.max(0, Math.ceil((qrExpiresAt - Date.now()) / 1000)))
    tick()
    const id = setInterval(tick, 500)
    return () => clearInterval(id)
  }, [phase, qrExpiresAt])
  useEffect(() => () => { qrRunRef.current += 1; qrAbortRef.current?.abort() }, [])

  const logout = async () => {
    const client = getClient()
    /* End any live call (and tell the peer) while the session can
       still send the discard; otherwise mic/camera/engine and the
       call overlay survived logout into the login screen. */
    await resetCall(true)
    try { await client?.logOut() } catch { /* already gone */ }
    cancelQrLogin(); clearAuthSecrets(); closeNotifications(); clearDownloads()
    dialogsRunRef.current += 1; archivedRunRef.current += 1; foldersRunRef.current += 1
    scheduledCountRunRef.current += 1
    setScheduledCounts({}); setScheduledOpen(false)
    clearComposerOverlays(null)
    setReplyTo(null); setEditing(null); setEmojiOpen(false)
    archivedInFlightRef.current = false; loadingMoreRef.current = false
    loadMoreRunRef.current += 1
    /* In-memory drafts go with the session; the stored copy stays
       owner-stamped for a same-account return (persist is skipped
       while signed out, so this clear does not wipe it). */
    setDrafts({}); typingNameRef.current.clear(); dialogActionBusyRef.current.clear()
    setCustomFolders([]); setFolderManagerOpen(false)
    clearDialogCache(me?.id ?? null); clearKnownSession(); setCachedRows([])
    setMe(null); setDialogs([]); setSelected(null); setMessages([]); setSheet(null)
    setArchivedDialogs(null); setDialogsHasMore(false); setArchivedHasMore(false)
    setDialogsLoading(false); setArchivedLoading(false); setLoadingMore(false)
    setDialogsError(null); setMoreError(null); setFolder('all')
    setTypingMap({}); setStatusMap({}); setReadOutMap({})
    setPhoosarBadge(0); setFabsHidden(false); setSenderProfile(null); setComposeMenuOpen(false); setReturnSheet(null)
    if (storiesTimerRef.current) { clearTimeout(storiesTimerRef.current); storiesTimerRef.current = null }
    setStoriesReady(false)
    setPhone('+95'); setError(null)
    setPhase('phone'); setNotice('Logout လုပ်ပြီးပြီ။')
  }

  /* ---------- chat open / history ---------- */
  const refreshScheduledCount = useCallback((peer: Peer) => {
    const client = getClient()
    if (!client) return
    const run = scheduledCountRunRef.current
    client.getAllScheduledMessages(peer)
      .then((list) => {
        if (run === scheduledCountRunRef.current)
          setScheduledCounts((prev) => ({ ...prev, [peer.id]: list.length }))
      })
      .catch(() => {})
  }, [getClient])

  const flashMessage = useCallback((id: number) => {
    setHighlightMsgId(id)
    requestAnimationFrame(() => {
      document.querySelector(`[data-msg-id="${id}"]`)?.scrollIntoView({ block: 'center', behavior: 'smooth' })
    })
    setTimeout(() => setHighlightMsgId((cur) => (cur === id ? null : cur)), 2600)
  }, [])

  const openChat = async (peer: Peer, jump?: Message | Date) => {
    const client = getClient()
    if (!client) return
    if (selected && selected.id !== peer.id) cancelTyping(selected)
    if (shouldClearComposerOverlays(selected?.id ?? null, peer.id))
      clearComposerOverlays(selected && pendingFile
        ? { peerId: selected.id, caption: pendingCaption } : null)
    closeNotifications(`xchat-${peer.id}`)
    setSelected(peer); setMessages([]); setError(null); setReplyTo(null); setEditing(null); setRecording(false)
    setInChatSearch(null); setEmojiOpen(false)
    setViewingOld(!!jump)
    stickBottomRef.current = !jump
    loadingOlderRef.current = false
    pendingPrependRef.current = null
    hasMoreHistoryRef.current = false
    setHasMoreHistory(false)
    refreshScheduledCount(peer)
    const dlg = dialogs.find((d) => d.peerId === peer.id)
      ?? archivedDialogs?.find((d) => d.peerId === peer.id)
    const mark = !jump && dlg && dlg.unread > 0 && dlg.lastReadIn > 0
      ? { peerId: peer.id, afterId: dlg.lastReadIn, count: dlg.unread } : null
    setUnreadMark(mark)
    { const read = (list: DialogItem[]) => list.map((d) => (d.peerId === peer.id ? { ...d, unread: 0, manuallyUnread: false, mentions: 0 } : d))
      setDialogs(read); setArchivedDialogs((prev) => (prev ? read(prev) : prev)) }
    setHistoryLoading(true)
    setChatFull(null)
    if (peer.type === 'chat') {
      client.getFullChat(peer).then((full) => {
        if (selectedIdRef.current === peer.id || selectedIdRef.current === null)
          setChatFull({ peerId: peer.id, linkedChat: full.linkedChat, slowmodeNext: full.slowmodeNextSendDate })
      }).catch(() => {})
    }
    try {
      let history = jump instanceof Date
        ? await client.getHistory(peer, {
            limit: 50, addOffset: -25,
            offset: { id: 0, date: Math.floor(jump.getTime() / 1000) },
          })
        : jump
          ? await client.getHistory(peer, {
              limit: 50, addOffset: -25,
              offset: { id: jump.id, date: Math.floor(jump.date.getTime() / 1000) },
            })
          : await client.getHistory(peer, { limit: 50 }).catch(async (e) => {
              // Public channel preview: retry resolving by username.
              if (peer.type === 'chat' && !peer.isMember && peer.username)
                return client.getHistory(peer.username, { limit: 50 })
              throw e
            })
      if (!jump && history.length === 0 && peer.type === 'chat' && !peer.isMember && peer.username)
        history = await client.getHistory(peer.username, { limit: 50 }).catch(() => history)
      if (selectedIdRef.current !== peer.id && selectedIdRef.current !== null) return
      const list = [...history].reverse()
      setMessages(list.map(toUi))
      /* A short first page means the whole history is already here;
         claiming more made scroll-up fire pointless loads. Jump opens
         are centred pages, so older messages exist unless page is tiny. */
      const more = jump ? list.length >= 25 : history.length >= 50
      hasMoreHistoryRef.current = more
      setHasMoreHistory(more)
      if (jump && !(jump instanceof Date)) {
        if (!list.some((m) => m.id === jump.id)) {
          setMessages((prev) => [...prev, toUi(jump)].sort((a, b) => a.date.getTime() - b.date.getTime()))
        }
        setTimeout(() => flashMessage(jump.id), 80)
      } else if (jump instanceof Date) {
        const near = list[list.length - 1]
        if (near) setTimeout(() => flashMessage(near.id), 80)
      } else if (mark && list.some((m) => m.id > mark.afterId)) {
        stickBottomRef.current = false
        const toUnread = () => {
          if (selectedIdRef.current !== peer.id || stickBottomRef.current) return
          const el = document.querySelector('.unread-sep')
          if (el) el.scrollIntoView({ block: 'start' })
          else scrollToBottom()
        }
        requestAnimationFrame(() => requestAnimationFrame(toUnread))
        /* Media/fonts growing the rows above can push the divider down
           after the first landing — settle once more, unless the user
           has already scrolled to the bottom themselves. */
        setTimeout(toUnread, 400)
      } else {
        const toBottom = () => {
          if (selectedIdRef.current === peer.id && stickBottomRef.current) scrollToBottom()
        }
        requestAnimationFrame(() => requestAnimationFrame(toBottom))
        /* Rows keep growing as media loads; without a settle pass the
           chat opened mid-history and only later jumped to the bottom. */
        setTimeout(toBottom, 150)
        setTimeout(toBottom, 500)
      }
      client.readHistory(peer).catch(() => {})
      client.openChat(peer).catch(() => {})
    } catch (e) { setError(errorToBurmese(e)) } finally { setHistoryLoading(false) }
  }

  openChatRef.current = openChat

  const jumpToMessage = useCallback((msg: Message) => {
    if (selectedIdRef.current === msg.chat.id) {
      const el = document.querySelector(`[data-msg-id="${msg.id}"]`)
      if (el) { flashMessage(msg.id); return }
    }
    void openChat(msg.chat, msg)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [flashMessage])

  const loadOlder = async () => {
    const client = getClient(); const el = scrollRef.current
    const peer = selected
    if (!client || !peer || loadingOlderRef.current || !hasMoreHistoryRef.current) return
    const oldest = messagesRef.current.find((m) => m.msg)?.msg
    if (!oldest) return
    loadingOlderRef.current = true
    setHistoryLoading(true)
    try {
      const history = await client.getHistory(peer, {
        limit: 50, offset: { id: oldest.id, date: Math.floor(oldest.date.getTime() / 1000) },
      })
      /* Chat switched while loading: never prepend into the wrong chat. */
      if (selectedIdRef.current !== peer.id) return
      const known = new Set(messagesRef.current.map((m) => m.msg?.id).filter((id) => id !== undefined))
      const older = [...history].reverse()
        .filter((m) => m.id < oldest.id && !known.has(m.id))
      const more = history.length >= 50 && older.length > 0
      hasMoreHistoryRef.current = more
      setHasMoreHistory(more)
      if (older.length) {
        stickBottomRef.current = false
        if (el) pendingPrependRef.current = {
          peerId: peer.id, prevHeight: el.scrollHeight, prevScrollTop: el.scrollTop,
        }
        setMessages((prev) => {
          const ids = new Set(prev.map((m) => m.msg?.id))
          return [...older.filter((m) => !ids.has(m.id)).map(toUi), ...prev]
        })
      }
    } catch (e) {
      if (selectedIdRef.current === peer.id) setError(errorToBurmese(e))
    } finally {
      loadingOlderRef.current = false
      if (selectedIdRef.current === peer.id) setHistoryLoading(false)
    }
  }
  loadOlderRef.current = loadOlder
  const onScrollMessages = () => {
    const el = scrollRef.current
    if (!el) return
    const distFromBottom = el.scrollHeight - el.scrollTop - el.clientHeight
    stickBottomRef.current = distFromBottom < 140
    setAwayFromBottom(distFromBottom > 420)
    if (stickBottomRef.current) setNewBelow(0)
    if (el.scrollTop < 240 && hasMoreHistory) void loadOlder()
    /* Single floating date pill while scrolling (bug #26): in-flow
       separators no longer stick/stack; this names the day at the
       top of the viewport and fades out once scrolling stops. */
    if (!floatDateRafRef.current) {
      floatDateRafRef.current = requestAnimationFrame(() => {
        floatDateRafRef.current = 0
        const pane = scrollRef.current
        if (!pane) return
        const seps = [...pane.querySelectorAll<HTMLElement>('.date-sep')]
          .map((n) => ({ top: n.offsetTop, height: n.offsetHeight, label: n.dataset.label ?? '' }))
        setFloatDate(floatingDateLabel(seps, pane.scrollTop))
      })
    }
    if (floatDateTimerRef.current) clearTimeout(floatDateTimerRef.current)
    floatDateTimerRef.current = setTimeout(() => setFloatDate(null), 1000)
  }

  /* ---------- instant send (optimistic + ordered queue) ---------- */
  const replaceTemp = useCallback((key: string, msg: Message) => {
    setMessages((prev) => {
      if (prev.some((m) => m.msg?.id === msg.id && m.key !== key)) return prev.filter((m) => m.key !== key)
      return prev.map((m) => (m.key === key ? toUi(msg) : m))
    })
    bumpDialog(msg, selectedIdRef.current === msg.chat.id)
  }, [bumpDialog])
  const failTemp = useCallback((key: string, err?: unknown) => {
    /* Connection failures queue for automatic retry when the line is
       back; Telegram refusals stay a plain failure for the user. */
    const network = isNetworkSendError(err)
    setMessages((prev) => prev.map((m) => {
      if (m.key !== key) return m
      const peerId = m.peerId ?? selectedIdRef.current ?? undefined
      if (network && (m.autoRetries ?? 0) < MAX_AUTO_RETRIES)
        return { ...m, status: 'failed' as const, queued: true, error: QUEUED_TEXT, peerId, progress: undefined }
      return { ...m, status: 'failed' as const, queued: false, error: err ? sendErrorToBurmese(err) : undefined, peerId, progress: undefined }
    }))
  }, [])
  const withSendTimeout = useCallback(async <T,>(ms: number, job: Promise<T>): Promise<T> => {
    let timer: ReturnType<typeof setTimeout> | undefined
    try {
      return await Promise.race([
        job,
        new Promise<never>((_, reject) => { timer = setTimeout(() => reject(new Error('SEND_TIMEOUT')), ms) }),
      ])
    } finally { if (timer) clearTimeout(timer) }
  }, [])

  const enqueueSend = useCallback((job: () => Promise<void>) => {
    sendQueueRef.current = sendQueueRef.current.then(job, job)
  }, [])

  const applyFormat = (mark: string) => {
    const ta = composerRef.current
    const start = ta?.selectionStart ?? draft.length
    const end = ta?.selectionEnd ?? draft.length
    const next = toggleFormatMark(draft, start, end, mark)
    onDraftChange(next.text)
    requestAnimationFrame(() => {
      const el = composerRef.current
      if (!el) return
      el.focus()
      el.setSelectionRange(next.selStart, next.selEnd)
    })
  }

  const sendTextNow = (override?: string) => {
    const client = getClient(); const peer = selected
    const raw = (override ?? draft).trim()
    if (!client || !peer) return
    if (!raw) {
      // Tapping send on an emptied edit silently did nothing.
      if (editing && override === undefined)
        setError('စာသား အလွတ်နဲ့ ပြင်လို့ မရဘူး။ ဖျက်ချင်ရင် မက်ဆေ့ချ်ကို ဖိထားပြီး ဖျက်ပါ။')
      return
    }
    if (messageLength(raw) > MESSAGE_LIMIT) {
      setError('မက်ဆေ့ချ် အရမ်းရှည်နေတယ် — စာလုံး ၄၀၉၆ လုံးအထိပဲ ပို့လို့ရတယ်။ နည်းနည်း လျှော့ပေးပါ။')
      return
    }
    // Slow mode: keep the draft and say how long is left instead of
    // firing a send the server rejects. Editing and long-press
    // scheduling stay available.
    if (slowRemaining > 0 && (override !== undefined || !editing)) {
      setError(`${slowmodeLabel(slowRemaining)}။ ဖိထားပြီး အချိန်သတ်မှတ် ပို့လို့တော့ ရတယ်။`)
      return
    }
    if (editing && override === undefined) {
      const target = editing
      setEditing(null)
      if (raw === target.text.trim()) return
      client.editMessage({ message: target, text: parseFormatting(raw) })
        // Message ids repeat per chat: after a chat switch this map
        // replaced an unrelated same-id bubble in the new chat.
        .then((m) => setMessages((prev) => prev.map((x) => (
          x.msg?.id === m.id && x.msg.chat.id === m.chat.id ? toUi(m) : x))))
        .catch((e) => {
          // Put the edited text back so a failed save loses nothing,
          // but never over a newer edit/reply the user armed since;
          // then it returns as that chat's draft instead.
          if (canRestoreComposerContext({
            sameChat: selectedIdRef.current === peer.id,
            hasEditing: !!editingMsgRef.current, hasReply: !!replyToRef.current,
          })) {
            setEditing(target); setEditText(raw)
          } else {
            setDrafts((prev) => ({ ...prev, [peer.id]: restoredDraftAfterFailure(prev[peer.id], raw) }))
          }
          setError(errorToBurmese(e))
        })
      return
    }
    /* An override send (bot command / reply keyboard) with an
       ordinary draft typed preserves that draft — and with it the
       reply target, link-preview toggle and typing indicator,
       which used to be cleared/attached to the override instead.
       While editing it must not clear the edit text either: draft
       IS the edit text then, and a leading '/' wiped it while the
       edit stayed armed empty. */
    const clearsDraft = sendClearsDraft(
      { editing: !!editing, override: override !== undefined, draft })
    const reply = clearsDraft ? replyForPeer(replyTo, peer.id) : null
    const noPreview = clearsDraft ? noLinkPreview : false
    const effect = override === undefined ? pickedEffect : null
    if (clearsDraft) { setReplyTo(null); setDraft(''); setNoLinkPreview(false) }
    setEmojiOpen(false); setBotCmdOpen(false); if (effect) setPickedEffect(null)
    // Draft is gone: stop "typing…" now, not only after the send
    // lands (an offline-queued send left it up until expiry).
    if (clearsDraft) cancelTyping(peer)
    const key = `tmp${Date.now()}-${Math.random().toString(36).slice(2, 8)}`
    const offlineNow = isConnDown(conn)
    const temp: UiMsg = {
      key, msg: null, text: parseFormatting(raw).text, date: new Date(),
      status: offlineNow ? 'failed' : 'sending',
      queued: offlineNow || undefined, error: offlineNow ? QUEUED_TEXT : undefined, peerId: peer.id,
      replyToId: reply?.id, replyText: reply ? previewText(reply) : undefined,
      replyName: reply?.sender.displayName,
      rawText: raw, noLinkPreview: noPreview,
      effectId: effect?.id, effectEmoji: effect?.emoji,
    }
    stickBottomRef.current = true
    setMessages((prev) => [...prev, temp])
    setDialogs((prev) => prev.map((d) => d.peerId === peer.id
      ? { ...d, lastMessage: d.lastMessage } : d))
    if (offlineNow) return
    enqueueSend(async () => {
      try {
        const parsed = parseFormatting(raw)
        const msg = await withSendTimeout(30000,
          client.sendText(peer, parsed.entities ? parsed : parsed.text, {
            ...(reply ? { replyTo: reply } : {}),
            ...(noPreview ? { disableWebPreview: true } : {}),
            ...(effect ? { effect: effect.id } : {}),
          }))
        replaceTemp(key, msg)
        cancelTyping(peer)
        // A slow-mode group starts a fresh wait after each send; the
        // open-time value alone left the next send to fail blind.
        if (peer.type === 'chat') {
          client.getFullChat(peer).then((full) => {
            if (selectedIdRef.current === peer.id)
              setChatFull((prev) => prev && prev.peerId === peer.id
                ? { ...prev, slowmodeNext: full.slowmodeNextSendDate } : prev)
          }).catch(() => {})
        }
      } catch (e) {
        const wait = String(e instanceof Error ? e.message : e).match(/SLOWMODE_WAIT_(\d+)/)
        if (wait && selectedIdRef.current === peer.id)
          setChatFull((prev) => prev && prev.peerId === peer.id
            ? { ...prev, slowmodeNext: new Date(Date.now() + Number(wait[1]) * 1000) } : prev)
        failTemp(key, e)
      }
    })
  }

  const scheduleNotice = (choice: ScheduleChoice) =>
    choice === 'online'
      ? 'အွန်လိုင်းဖြစ်မှ ပို့ဖို့ သတ်မှတ်ထားပြီ။'
      : `${formatYangon(choice)} မှာ ပို့ဖို့ သတ်မှတ်ထားပြီ။`

  const scheduleTextNow = (choice: ScheduleChoice) => {
    const client = getClient(); const peer = selected
    const raw = draft.trim()
    setSchedulePicker(null)
    if (!client || !peer || !raw) return
    if (messageLength(raw) > MESSAGE_LIMIT) {
      setError('မက်ဆေ့ချ် အရမ်းရှည်နေတယ် — စာလုံး ၄၀၉၆ လုံးအထိပဲ ပို့လို့ရတယ်။ နည်းနည်း လျှော့ပေးပါ။')
      return
    }
    const reply = replyForPeer(replyTo, peer.id)
    const noPreview = noLinkPreview
    const effect = pickedEffect
    setReplyTo(null); setDraft(''); setEmojiOpen(false); setNoLinkPreview(false); setPickedEffect(null)
    cancelTyping(peer)
    enqueueSend(async () => {
      try {
        const parsed = parseFormatting(raw)
        await withSendTimeout(30000, client.sendText(peer, parsed.entities ? parsed : parsed.text, {
          ...(reply ? { replyTo: reply } : {}),
          ...(noPreview ? { disableWebPreview: true } : {}),
          ...(effect ? { effect: effect.id } : {}),
          schedule: choice,
        }))
        setNotice(scheduleNotice(choice))
        refreshScheduledCount(peer)
      } catch (e) {
        setError(sendErrorToBurmese(e))
        if (effect) setPickedEffect((prev) => prev ?? effect)
        // A newer draft typed while scheduling used to swallow the
        // failed text entirely; merge it back instead of dropping it.
        setDrafts((prev) => ({ ...prev, [peer.id]: restoredDraftAfterFailure(prev[peer.id], raw) }))
        if (reply && canRestoreComposerContext({
          sameChat: selectedIdRef.current === peer.id,
          hasEditing: !!editingMsgRef.current, hasReply: !!replyToRef.current,
        })) setReplyTo(reply)
      }
    })
  }

  const retryTemp = (m: UiMsg, auto = false) => {
    const client = getClient()
    const peer = (m.peerId != null ? dialogsRef.current.find((d) => d.peerId === m.peerId)?.peer : undefined)
      ?? (selected && (m.peerId == null || selected.id === m.peerId) ? selected : null)
    if (!client || !peer) return
    if (retryInFlightRef.current.has(m.key)) return
    retryInFlightRef.current.add(m.key)
    setMessages((prev) => prev.map((x) => (x.key === m.key
      ? { ...x, status: 'sending' as const, queued: false, error: undefined, peerId: peer.id, autoRetries: (x.autoRetries ?? 0) + (auto ? 1 : 0) }
      : x)))
    if (!writeState(peer).canWrite) {
      retryInFlightRef.current.delete(m.key)
      failTemp(m.key, new Error('CHAT_WRITE_FORBIDDEN'))
      return
    }
    enqueueSend(async () => {
      try {
        if (m.file && m.mediaKind === 'videonote') {
          replaceTemp(m.key, await sendVideoNoteMedia(client, peer, { ...m, file: m.file }, (done, total) => setMessages((prev) =>
            prev.map((x) => (x.key === m.key ? { ...x, progress: total ? Math.round((done / total) * 100) : undefined } : x)))))
        } else if (m.file && m.isVoice) {
          replaceTemp(m.key, await withSendTimeout(120000, client.sendMedia(peer,
            InputMedia.voice(m.file, { duration: m.duration, waveform: m.waveform }),
            m.replyToId ? { replyTo: m.replyToId } : undefined)))
        } else if (m.special) {
          replaceTemp(m.key, await sendSpecialMedia(client, peer, m.special, m.replyToId))
        } else if (m.file) {
          const cap = parseFormatting(m.rawText ?? m.text)
          const caption = cap.text ? (cap.entities ? cap : cap.text) : undefined
          const media = m.file.type.startsWith('image/')
            ? InputMedia.photo(m.file, { caption, spoiler: m.mediaSpoiler, ttlSeconds: m.mediaTtl })
            : m.file.type.startsWith('video/')
              ? InputMedia.video(m.file, { caption, spoiler: m.mediaSpoiler, ttlSeconds: m.mediaTtl })
            : m.file.type.startsWith('audio/') ? InputMedia.audio(m.file, { duration: m.duration })
            : InputMedia.document(m.file, { fileName: m.file.name, caption })
          replaceTemp(m.key, await withSendTimeout(180000, client.sendMedia(peer, media, m.replyToId ? { replyTo: m.replyToId } : undefined)))
        } else {
          const parsed = parseFormatting(m.rawText ?? m.text)
          replaceTemp(m.key, await withSendTimeout(30000, client.sendText(peer, parsed.entities ? parsed : parsed.text, {
            ...(m.replyToId ? { replyTo: m.replyToId } : {}),
            ...(m.noLinkPreview ? { disableWebPreview: true } : {}),
            ...(m.effectId ? { effect: m.effectId } : {}),
          })))
        }
      } catch (e) { failTemp(m.key, e) } finally { retryInFlightRef.current.delete(m.key) }
    })
  }

  /* Offline queue: queued bubbles retry themselves once the connection
     is back (short first delay, then growing backoff, capped attempts
     in failTemp). The browser 'online' event also flushes, in case the
     connection state lags behind the real line. */
  const flushQueued = () => {
    if (flushingRef.current) return
    const queued = messagesRef.current.filter((m) => m.queued && m.status === 'failed')
    if (!queued.length) return
    flushingRef.current = true
    queued.forEach((m) => retryTemp(m, true))
    setTimeout(() => { flushingRef.current = false }, 1500)
  }
  flushQueuedRef.current = flushQueued
  useEffect(() => {
    if (isConnDown(conn)) return
    const queued = messages.filter((m) => m.queued && m.status === 'failed')
    if (!queued.length) return
    const attempt = Math.max(...queued.map((m) => m.autoRetries ?? 0))
    const t = setTimeout(() => flushQueuedRef.current?.(), attempt === 0 ? 800 : Math.min(30000, 4000 * attempt))
    return () => clearTimeout(t)
  }, [conn, messages])
  useEffect(() => {
    const onOnline = () => flushQueuedRef.current?.()
    window.addEventListener('online', onOnline)
    return () => window.removeEventListener('online', onOnline)
  }, [])

  /* Poll/quiz, contact and location sends (optimistic, retryable). */
  const sendSpecialMedia = async (
    client: TgClient, peer: Peer,
    special: NonNullable<UiMsg['special']>, replyToId?: number,
  ): Promise<Message> => {
    const params = replyToId ? { replyTo: replyToId } : undefined
    if (special.kind === 'poll') {
      const d = special.draft
      const common = {
        question: d.question,
        answers: d.answers,
        public: !d.anonymous,
        ...(d.closeMinutes ? { closePeriod: d.closeMinutes * 60 } : {}),
      }
      const media = d.quiz
        ? InputMedia.quiz({ ...common, correct: d.correct, ...(d.solution ? { solution: d.solution } : {}) })
        : InputMedia.poll({ ...common, multiple: d.multiple })
      return withSendTimeout(30000, client.sendMedia(peer, media, params))
    }
    if (special.kind === 'contact') {
      const d = special.draft
      return withSendTimeout(30000, client.sendMedia(peer, InputMedia.contact({
        phone: d.phone, firstName: d.firstName, ...(d.lastName ? { lastName: d.lastName } : {}),
      }), params))
    }
    const media = special.liveMinutes
      ? InputMedia.geoLive(special.lat, special.lng, { period: special.liveMinutes * 60, accuracy: special.accuracy })
      : InputMedia.geo(special.lat, special.lng, { accuracy: special.accuracy })
    const sent = await withSendTimeout(30000, client.sendMedia(peer, media, params))
    if (special.liveMinutes) startLiveLocationWatch(client, peer, sent, special.liveMinutes)
    return sent
  }

  const stopLiveLocation = (noticeText?: string) => {
    const w = liveWatchRef.current
    if (w) { navigator.geolocation?.clearWatch(w.watchId); clearTimeout(w.timer); liveWatchRef.current = null }
    setLiveLoc((prev) => {
      if (prev) {
        const client = getClient()
        client?.editMessage({
          chatId: prev.peerId, message: prev.msgId,
          media: InputMedia.geoLive(0, 0, { stopped: true }),
        }).catch(() => {})
      }
      return null
    })
    if (noticeText) setNotice(noticeText)
  }

  const startLiveLocationWatch = (client: TgClient, peer: Peer, sent: Message, liveMinutes: number) => {
    if (!navigator.geolocation) return
    if (liveWatchRef.current) {
      navigator.geolocation.clearWatch(liveWatchRef.current.watchId)
      clearTimeout(liveWatchRef.current.timer)
    }
    const until = Date.now() + liveMinutes * 60000
    setLiveLoc({ peerId: peer.id, msgId: sent.id, until })
    const state = { watchId: 0, timer: setTimeout(() => stopLiveLocation('တိုက်ရိုက်တည်နေရာ မျှဝေတာ ပြီးသွားပြီ။'), liveMinutes * 60000), lastEdit: Date.now() }
    state.watchId = navigator.geolocation.watchPosition((pos) => {
      if (Date.now() - state.lastEdit < 15000) return
      state.lastEdit = Date.now()
      const remain = Math.max(60, Math.round((until - Date.now()) / 1000))
      client.editMessage({
        chatId: peer.id, message: sent.id,
        media: InputMedia.geoLive(pos.coords.latitude, pos.coords.longitude, {
          period: remain, accuracy: pos.coords.accuracy ?? undefined,
        }),
      }).catch(() => {})
    }, () => {}, { enableHighAccuracy: true, maximumAge: 10000 })
    liveWatchRef.current = state
    setNotice('တိုက်ရိုက်တည်နေရာ မျှဝေနေတယ်။ App ပိတ်ရင် ရပ်သွားမယ်။')
  }

  const sendSpecialNow = (special: NonNullable<UiMsg['special']>, label: string,
    ctx?: { peer: Peer; reply: Message | null; accountId: number | null }) => {
    const client = getClient(); const peer = ctx?.peer ?? selected
    if (!client || !peer) return
    if (ctx?.accountId != null && me && ctx.accountId !== me.id) {
      setNotice('အကောင့် ပြောင်းသွားလို့ တည်နေရာကို မပို့လိုက်ဘူး။')
      return
    }
    const reply = ctx ? ctx.reply : replyForPeer(replyTo, peer.id)
    if (!ctx || (replyToRef.current?.id === reply?.id
      && replyToRef.current?.chat.id === reply?.chat.id)) setReplyTo(null)
    cancelTyping(peer)
    const key = `tmp${Date.now()}-${Math.random().toString(36).slice(2, 8)}`
    const temp: UiMsg = {
      key, msg: null, text: label, date: new Date(), status: 'sending',
      replyToId: reply?.id, replyText: reply ? previewText(reply) : undefined, replyName: reply?.sender.displayName, special,
    }
    // Location resolves async: the bubble belongs only in the chat it
    // was picked in, never in whichever chat is open by then.
    const sameChat = recordingTarget(peer.id, selectedIdRef.current) === 'same'
    if (sameChat) {
      stickBottomRef.current = true
      setMessages((prev) => [...prev, temp])
    }
    enqueueSend(async () => {
      try { replaceTemp(key, await sendSpecialMedia(client, peer, special, reply?.id)) }
      catch (e) { if (sameChat) failTemp(key, e); else setError(sendErrorToBurmese(e)) }
    })
  }

  const sendLocationNow = (liveMinutes: number) => {
    setAttachOpen(false)
    if (!navigator.geolocation) { setError('ဒီဖုန်း/ဘရောက်ဇာမှာ တည်နေရာ သုံးလို့မရဘူး။'); return }
    // GPS can take seconds: capture chat+reply now, or the location
    // landed in whichever chat the user opened while waiting.
    const ctx = selected
      ? { peer: selected, reply: replyForPeer(replyTo, selected.id), accountId: me?.id ?? null }
      : undefined
    setNotice('တည်နေရာ ရှာနေတယ်…')
    navigator.geolocation.getCurrentPosition(
      (pos) => sendSpecialNow(
        { kind: 'geo', lat: pos.coords.latitude, lng: pos.coords.longitude, accuracy: pos.coords.accuracy ?? undefined, liveMinutes },
        liveMinutes ? 'တိုက်ရိုက်တည်နေရာ' : 'တည်နေရာ', ctx),
      (err) => setError(err.code === err.PERMISSION_DENIED
        ? 'တည်နေရာ ခွင့်ပြုချက် မရလို့ ပို့လို့မရဘူး။ ဘရောက်ဇာ ဆက်တင်မှာ ခွင့်ပြုပေးပါ။'
        : 'တည်နေရာ ရှာလို့ မရဘူး။ ခဏနေမှ ထပ်စမ်းကြည့်ပါ။'),
      { enableHighAccuracy: true, timeout: 15000, maximumAge: 30000 },
    )
  }

  const sendFileNow = (file: File, caption: string, schedule?: ScheduleChoice,
    opts?: { spoiler?: boolean; ttl?: number | null }) => {
    const client = getClient(); const peer = selected
    if (!client || !peer) return
    const reply = replyForPeer(replyTo, peer.id); setReplyTo(null)
    cancelTyping(peer)
    const kind = file.type.startsWith('image/') ? 'photo' : file.type.startsWith('video/') ? 'video' : 'file'
    const key = `tmp${Date.now()}-${Math.random().toString(36).slice(2, 8)}`
    const temp: UiMsg = {
      key, msg: null, text: parseFormatting(caption).text, rawText: caption,
      date: new Date(), status: 'sending', file,
      mediaName: file.name, mediaKind: kind as UiMsg['mediaKind'],
      mediaUrl: kind !== 'file' ? URL.createObjectURL(file) : undefined,
      replyToId: reply?.id, replyText: reply ? previewText(reply) : undefined, replyName: reply?.sender.displayName,
      mediaSpoiler: opts?.spoiler || undefined,
      mediaTtl: opts?.ttl ?? undefined,
    }
    stickBottomRef.current = true
    if (!schedule) setMessages((prev) => [...prev, temp])
    enqueueSend(async () => {
      try {
        /* Caption marks parse like a text send: the caption is
           seeded from the composer draft, so **bold** typed there
           used to arrive as literal stars on the photo. */
        const cap = parseFormatting(caption)
        const capInput = cap.text ? (cap.entities ? cap : cap.text) : undefined
        const media = kind === 'photo'
          ? InputMedia.photo(file, { caption: capInput, spoiler: opts?.spoiler, ttlSeconds: opts?.ttl ?? undefined })
          : kind === 'video'
            ? InputMedia.video(file, { caption: capInput, spoiler: opts?.spoiler, ttlSeconds: opts?.ttl ?? undefined })
          : InputMedia.document(file, { fileName: file.name, caption: capInput })
        const sent = await withSendTimeout(180000, client.sendMedia(peer, media, {
          ...(reply ? { replyTo: reply } : {}),
          ...(schedule ? { schedule } : {}),
          progressCallback: (done, total) => setMessages((prev) =>
            prev.map((x) => (x.key === key ? { ...x, progress: total ? Math.round((done / total) * 100) : undefined } : x))),
        }))
        if (schedule) { setNotice(scheduleNotice(schedule)); refreshScheduledCount(peer) }
        else replaceTemp(key, sent)
      } catch (e) {
        if (schedule) setError(sendErrorToBurmese(e))
        else failTemp(key, e)
      }
    })
  }

  const sendVoiceNow = (result: VoiceResult, schedule?: ScheduleChoice, ctx?: RecordCtx | null) => {
    const client = getClient(); const peer = ctx?.peer ?? selected
    setRecording(false)
    if (!client || !peer) return
    if (ctx?.accountId != null && me && ctx.accountId !== me.id) {
      setNotice('အကောင့် ပြောင်းသွားလို့ အသံမက်ဆေ့ချ်ကို မပို့လိုက်ဘူး။')
      return
    }
    const reply = ctx ? ctx.reply : replyTo
    if (!ctx || replyTo?.id === reply?.id) setReplyTo(null)
    if (peer.id !== me?.id) client.sendTyping(peer, 'cancel').catch(() => {})
    const target = recordingTarget(peer.id, selected?.id ?? null)
    const key = `tmp${Date.now()}-${Math.random().toString(36).slice(2, 8)}`
    const temp: UiMsg = {
      key, msg: null, text: '', date: new Date(), status: 'sending', file: result.file,
      mediaKind: 'voice', mediaUrl: URL.createObjectURL(result.file),
      duration: result.duration, waveform: result.waveform, isVoice: result.isVoice,
      replyToId: reply?.id, replyText: reply ? previewText(reply) : undefined, replyName: reply?.sender.displayName,
    }
    if (target === 'same') stickBottomRef.current = true
    if (!schedule && target === 'same') setMessages((prev) => [...prev, temp])
    enqueueSend(async () => {
      try {
        const media = result.isVoice
          ? InputMedia.voice(result.file, { duration: result.duration, waveform: result.waveform })
          : InputMedia.audio(result.file, { duration: result.duration, title: 'အသံမက်ဆေ့ချ်' })
        const sent = await withSendTimeout(120000, client.sendMedia(peer, media, {
          ...(reply ? { replyTo: reply } : {}),
          ...(schedule ? { schedule } : {}),
          progressCallback: (done, total) => setMessages((prev) =>
            prev.map((x) => (x.key === key ? { ...x, progress: total ? Math.round((done / total) * 100) : undefined } : x))),
        }))
        if (schedule) { setNotice(scheduleNotice(schedule)); refreshScheduledCount(peer) }
        else replaceTemp(key, sent)
        client.sendTyping(peer, 'cancel').catch(() => {})
      } catch (e) {
        // No bubble to mark failed when the user is in another chat.
        if (schedule || target !== 'same') setError(sendErrorToBurmese(e))
        else failTemp(key, e)
      }
    })
  }

  /* Send a recorded round video. MP4 goes as a proper round note;
     if a WebM round note is rejected for format reasons, retry once
     as a regular video so the message still arrives. */
  const sendVideoNoteMedia = async (
    client: TgClient, peer: Peer,
    m: { file: File; duration?: number; width?: number; height?: number; thumbFile?: File; isMp4?: boolean; replyToId?: number },
    onProgress: (done: number, total: number) => void,
    schedule?: ScheduleChoice,
  ): Promise<Message> => {
    const params = {
      ...(m.replyToId ? { replyTo: m.replyToId } : {}),
      ...(schedule ? { schedule } : {}),
      progressCallback: onProgress,
    }
    try {
      return await withSendTimeout(180000, client.sendMedia(peer, InputMedia.video(m.file, {
        isRound: true,
        width: m.width ?? 480,
        height: m.height ?? 480,
        duration: m.duration,
        supportsStreaming: m.isMp4,
        thumb: m.thumbFile,
      }), params))
    } catch (e) {
      const t = e instanceof Error ? e.message : String(e)
      if (!m.isMp4 && /MEDIA|VIDEO|FORMAT|CONTENT_TYPE|INVALID|UNSUPPORTED/i.test(t)) {
        setNotice('အဝိုင်းပုံစံနဲ့ ပို့မရလို့ ဗီဒီယိုအနေနဲ့ ပို့လိုက်တယ်။')
        return withSendTimeout(180000, client.sendMedia(peer, InputMedia.video(m.file, {
          width: m.width ?? 480,
          height: m.height ?? 480,
          duration: m.duration,
          thumb: m.thumbFile,
        }), params))
      }
      throw e
    }
  }

  const sendVideoNoteNow = (result: VideoNoteResult, schedule?: ScheduleChoice, ctx?: RecordCtx | null) => {
    const client = getClient(); const peer = ctx?.peer ?? selected
    setVideoRecording(false)
    if (!client || !peer) return
    if (ctx?.accountId != null && me && ctx.accountId !== me.id) {
      setNotice('အကောင့် ပြောင်းသွားလို့ ဗီဒီယိုအဝိုင်းကို မပို့လိုက်ဘူး။')
      return
    }
    const reply = ctx ? ctx.reply : replyTo
    if (!ctx || replyTo?.id === reply?.id) setReplyTo(null)
    if (peer.id !== me?.id) client.sendTyping(peer, 'cancel').catch(() => {})
    const target = recordingTarget(peer.id, selected?.id ?? null)
    const key = `tmp${Date.now()}-${Math.random().toString(36).slice(2, 8)}`
    const temp: UiMsg = {
      key, msg: null, text: '', date: new Date(), status: 'sending', file: result.file,
      mediaKind: 'videonote', mediaUrl: URL.createObjectURL(result.file),
      duration: result.duration, isMp4: result.isMp4, thumbFile: result.thumb,
      width: result.width, height: result.height,
      replyToId: reply?.id, replyText: reply ? previewText(reply) : undefined, replyName: reply?.sender.displayName,
    }
    if (target === 'same') stickBottomRef.current = true
    if (!schedule && target === 'same') setMessages((prev) => [...prev, temp])
    enqueueSend(async () => {
      try {
        const sent = await sendVideoNoteMedia(client, peer, { ...temp, file: result.file }, (done, total) => setMessages((prev) =>
          prev.map((x) => (x.key === key ? { ...x, progress: total ? Math.round((done / total) * 100) : undefined } : x))), schedule)
        if (schedule) { setNotice(scheduleNotice(schedule)); refreshScheduledCount(peer) }
        else replaceTemp(key, sent)
        client.sendTyping(peer, 'cancel').catch(() => {})
      } catch (e) {
        if (schedule || target !== 'same') setError(sendErrorToBurmese(e))
        else failTemp(key, e)
      }
    })
  }

  const toggleMuteSelected = async () => {
    const client = getClient(); const peer = selected
    if (!client || !peer) return
    const dialog = findDialog(peer.id)
    const muted = dialog?.muted ?? false
    try {
      await setChatMute(client, peer, muted ? null : Infinity)
      applyMuteEverywhere(peer.id, !muted)
      setNotice(muted ? 'အသံ ပြန်ဖွင့်ပြီးပြီ။' : 'အသံ ပိတ်ပြီးပြီ။')
    } catch (e) { setError(errorToBurmese(e)) }
  }
  const joinSelected = async () => {
    const client = getClient(); const peer = selected
    if (!client || !peer || joinBusy) return
    setJoinBusy(true)
    try {
      await client.joinChat(peer)
      setNotice('ဝင်ပြီးပြီ။')
      void loadDialogs(client)
      const fresh = await client.getChat(peer).catch(() => null)
      if (fresh) setSelected(fresh)
    } catch (e) { setError(errorToBurmese(e)) } finally { setJoinBusy(false) }
  }

  const cancelTyping = (peer: Peer) => {
    if (typingSentRef.current.peerId !== peer.id) return
    typingSentRef.current = { peerId: 0, at: 0, peer: null }
    getClient()?.sendTyping(peer, 'cancel').catch(() => {})
  }
  // Closing the chat (Back, edge swipe, tab switch) left "စာရိုက်နေတယ်"
  // up on the other side until it expired; switching chats already
  // cancelled, closing to the list did not.
  useEffect(() => {
    if (!selected && typingSentRef.current.peer) cancelTyping(typingSentRef.current.peer)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selected])
  const onDraftChange = (text: string) => {
    setDraft(text)
    const client = getClient(); const peer = selected
    if (!client || !peer || peer.id === me?.id) return
    // Editing is not typing: cancel any indicator sent before the edit
    // started instead of leaving it up until it expires.
    if (editing) { cancelTyping(peer); return }
    if (shouldCancelTyping({ sentPeerId: typingSentRef.current.peerId, peerId: peer.id, text })) {
      cancelTyping(peer); return
    }
    if (!text.trim() || text.trimStart().startsWith('/')) return
    const now = Date.now()
    const last = typingSentRef.current
    if (last.peerId !== peer.id || now - last.at > 4000) {
      typingSentRef.current = { peerId: peer.id, at: now, peer }
      client.sendTyping(peer, 'typing').catch(() => {})
    }
  }
  // Emoji goes in at the cursor (replacing any selection), not always
  // appended at the end; focus only returns if the composer had it, so
  // tapping emoji on a phone does not pop the keyboard back up.
  const insertEmoji = (e: string) => {
    const el = composerRef.current
    const start = el?.selectionStart ?? draft.length
    const end = el?.selectionEnd ?? draft.length
    const hadFocus = !!el && document.activeElement === el
    onDraftChange(draft.slice(0, start) + e + draft.slice(end))
    if (hadFocus) requestAnimationFrame(() => {
      const ta = composerRef.current
      if (ta) { ta.focus(); ta.setSelectionRange(start + e.length, start + e.length) }
    })
  }

  /* ---------- message actions ---------- */
  const react = async (msg: Message, emoji: string | tl.Long) => {
    const client = getClient(); if (!client) return
    setMenu(null)
    /* Custom-emoji reactions carry a document id (tl.Long), not text —
       compare/pass it as-is; String() would send the raw id as an emoji. */
    /* Busy per message, not per emoji: tapping ❤️ then 👍 quickly
       ran both writes and the slower response overwrote the newer
       reaction state in the bubble. */
    const key = `${msg.chat.id}:${msg.id}`
    if (reactBusyRef.current.has(key)) return
    reactBusyRef.current.add(key)
    const mine = msg.reactions?.reactions.some(
      (r) => r.order !== null && String(r.emoji) === String(emoji))
    try {
      const updated = msg.chat.id === me?.id
        ? await client.sendReaction({ chatId: 'me', message: msg.id, emoji: mine ? null : emoji })
        : await client.sendReaction({ message: msg, emoji: mine ? null : emoji })
      if (updated) setMessages((prev) => prev.map((m) => (m.msg && sameMessage({ id: m.msg.id, chatId: m.msg.chat.id }, { id: updated.id, chatId: updated.chat.id }) ? toUi(updated) : m)))
    } catch (e) { setError(errorToBurmese(e)) } finally { reactBusyRef.current.delete(key) }
  }
  const deleteMsg = (msg: Message, revoke: boolean) => {
    const client = getClient(); if (!client) return
    setMenu(null)
    setConfirm({
      text: revoke ? 'ဒီမက်ဆေ့ချ်ကို လူတိုင်းဆီက ဖျက်မလား?' : 'ဒီမက်ဆေ့ချ်ကို ကိုယ့်ဆီကပဲ ဖျက်မလား?',
      action: () => {
        if (editingMsgRef.current?.id === msg.id
          && editingMsgRef.current.chat.id === msg.chat.id) setEditing(null)
        if (replyToRef.current?.id === msg.id
          && replyToRef.current.chat.id === msg.chat.id) setReplyTo(null)
        /* Message ids repeat across chats: if the open chat changed
           since the menu opened, messagesRef is another chat — only
           touch bubbles/preview when this chat is still open (the
           delete update recomputes the preview otherwise). Keep the
           removed bubble + preview so a failed delete (offline, no
           permission) restores them instead of vanishing locally. */
        const ref = { id: msg.id, chatId: msg.chat.id }
        const stillOpen = selectedIdRef.current === msg.chat.id
        const removedIndex = stillOpen
          ? messagesRef.current.findIndex((m) => m.msg && sameMessage({ id: m.msg.id, chatId: m.msg.chat.id }, ref))
          : -1
        const removed = removedIndex >= 0 ? messagesRef.current[removedIndex] : null
        const remaining = stillOpen
          ? messagesRef.current.filter((m) => m.msg && !sameMessage({ id: m.msg.id, chatId: m.msg.chat.id }, ref))
          : []
        const prevMsg = remaining.length ? remaining[remaining.length - 1].msg : null
        if (stillOpen) {
          setMessages((prev) => prev.filter((m) => !m.msg || !sameMessage({ id: m.msg.id, chatId: m.msg.chat.id }, ref)))
          const applyPreview = (list: DialogItem[]) => list.map((d) =>
            d.peerId === msg.chat.id && d.lastMessage?.id === msg.id
              ? { ...d, lastMessage: prevMsg } : d)
          setDialogs(applyPreview)
          setArchivedDialogs((prev) => (prev ? applyPreview(prev) : prev))
        }
        client.deleteMessages([msg], { revoke }).catch((e) => {
          if (removed && selectedIdRef.current === msg.chat.id) {
            setMessages((prev) => prev.some((m) => m.msg && sameMessage({ id: m.msg.id, chatId: m.msg.chat.id }, ref))
              ? prev : reinsertAt(prev, removed, removedIndex))
            const restorePreview = (list: DialogItem[]) => list.map((d) =>
              d.peerId === msg.chat.id && (d.lastMessage === prevMsg || d.lastMessage === null)
                ? { ...d, lastMessage: msg } : d)
            setDialogs(restorePreview)
            setArchivedDialogs((prev) => (prev ? restorePreview(prev) : prev))
          }
          setError(errorToBurmese(e))
        })
      },
    })
  }
  const pinMsg = async (msg: Message) => {
    const client = getClient(); if (!client) return
    setMenu(null)
    const key = `${msg.chat.id}:${msg.id}`
    if (pinBusyRef.current.has(key)) return
    pinBusyRef.current.add(key)
    const target = !msg.isPinned
    try {
      if (target) await client.pinMessage({ message: msg, bothSides: true })
      else await client.unpinMessage({ message: msg })
      setNotice(target ? 'ပင် ထိုးပြီးပြီ။' : 'ပင် ဖြုတ်ပြီးပြီ။')
      window.dispatchEvent(new CustomEvent('xchat-pinned-changed', {
        detail: { chatId: msg.chat.id, msgId: msg.id, pinned: target },
      }))
    } catch (e) { setError(errorToBurmese(e)) } finally { pinBusyRef.current.delete(key) }
  }
  const forwardTo = async (peer: Peer) => {
    const client = getClient(); const msg = forwardMsg
    setForwardMsg(null)
    if (!client || !msg) return
    try {
      await client.forwardMessages({ toChatId: peer, messages: [msg] })
      setNotice(`${peer.displayName} ဆီ ပို့ပြီးပြီ။`)
      void loadDialogs(client)
    } catch (e) { setError(errorToBurmese(e)) }
  }

  /* ---------- dialog actions ---------- */
  const dialogAction = async (d: DialogItem, action: string) => {
    const client = getClient(); if (!client) return
    setMenu(null)
    /* Swipe/menu double-taps fired the same action twice (archive
       twice = error toast, pin/unpin racing). One action per chat
       at a time; leave/delete only open the confirm here. */
    const guarded = action !== 'leave' && action !== 'delete'
    if (guarded) {
      if (dialogActionBusyRef.current.has(d.peerId)) return
      dialogActionBusyRef.current.add(d.peerId)
    }
    try {
      if (action === 'pin' || action === 'unpin') {
        await client.call({ _: 'messages.toggleDialogPin', pinned: action === 'pin', peer: { _: 'inputDialogPeer', peer: d.peer.inputPeer } })
        const pin = (list: DialogItem[]) => reorderAfterPin(list, d.peerId, action === 'pin')
        setDialogs(pin)
        setArchivedDialogs((prev) => (prev ? pin(prev) : prev))
      } else if (action === 'mute' || action === 'unmute') {
        await setChatMute(client, d.peer, action === 'mute' ? Infinity : null)
        applyMuteEverywhere(d.peerId, action === 'mute')
      } else if (action === 'archive') {
        await client.archiveChats(d.peer)
        /* Move the LATEST row into the loaded archived list: inserting
           the tap-time snapshot reverted a message/unread bump that
           landed during the request. If the row already left the main
           list (deleted/archived elsewhere meanwhile) do not resurrect
           it. Nulling the archived list made every other archived row
           vanish from Unread/custom folders until the Archived tab was
           tapped again. Pin state does not carry across folders. */
        const latest = dialogsRef.current.find((x) => x.peerId === d.peerId)
        setDialogs((prev) => prev.filter((x) => x.peerId !== d.peerId))
        if (latest) setArchivedDialogs((prev) => (prev
          ? insertDialogRow(prev, { ...latest, archived: true, pinned: false })
          : prev))
      } else if (action === 'unarchive') {
        await client.unarchiveChats(d.peer)
        const latest = archivedRef.current?.find((x) => x.peerId === d.peerId)
        setArchivedDialogs((prev) => (prev ? prev.filter((x) => x.peerId !== d.peerId) : prev))
        /* Insert locally: a full first-page refetch shrank a paged-in
           list back to 40 and flashed the loading state. */
        if (latest) setDialogs((prev) => insertDialogRow(prev, { ...latest, archived: false, pinned: false }))
      } else if (action === 'read') {
        await client.readHistory(d.peer)
        closeNotifications(`xchat-${d.peerId}`)
        const read = (list: DialogItem[]) => list.map((x) => (x.peerId === d.peerId ? { ...x, unread: 0, manuallyUnread: false, mentions: 0 } : x))
        setDialogs(read)
        setArchivedDialogs((prev) => (prev ? read(prev) : prev))
      } else if (action === 'unread') {
        await client.markChatUnread(d.peer)
        const unread = (list: DialogItem[]) => list.map((x) => (x.peerId === d.peerId ? { ...x, manuallyUnread: true } : x))
        setDialogs(unread)
        setArchivedDialogs((prev) => (prev ? unread(prev) : prev))
      } else if (action === 'leave' || action === 'delete') {
        setConfirm({
          text: action === 'leave' ? `${d.name} ကနေ ထွက်မလား?` : `${d.name} chat ကို ဖျက်မလား?`,
          action: () => {
            const job = action === 'leave' ? client.leaveChat(d.peer) : client.deleteHistory(d.peer, { mode: 'delete' })
            job.then(() => {
              closeNotifications(`xchat-${d.peerId}`)
              setDialogs((prev) => prev.filter((x) => x.peerId !== d.peerId))
              setArchivedDialogs((prev) => (prev ? prev.filter((x) => x.peerId !== d.peerId) : prev))
              if (selectedIdRef.current === d.peerId) setSelected(null)
            }).catch((e) => setError(errorToBurmese(e)))
          },
        })
      }
    } catch (e) { setError(errorToBurmese(e)) }
    finally { if (guarded) dialogActionBusyRef.current.delete(d.peerId) }
  }

  const activeCustomFolder = folder.startsWith('custom:')
    ? customFolders.find((f) => `custom:${f.id}` === folder) ?? null : null
  const sourceDialogs = folder === 'archived' ? (archivedDialogs ?? [])
    : shouldMergeArchived(folder, !!activeCustomFolder) && archivedDialogs
      ? sortMergedDialogs([...dialogs, ...archivedDialogs.filter((a) => !dialogs.some((d) => d.peerId === a.peerId))])
      : dialogs
  const filteredDialogs = useMemo(() => {
    let list = sourceDialogs
    if (folder === 'personal') list = list.filter(isPersonalDialog)
    else if (folder === 'groups') list = list.filter((d) => d.kind === 'group')
    else if (folder === 'channels') list = list.filter((d) => d.kind === 'channel')
    else if (folder === 'unread') list = list.filter(isUnreadRow)
    else if (activeCustomFolder) {
      list = sortFolderDialogs(activeCustomFolder, list.filter((d) => folderMatches(activeCustomFolder, d)))
    }
    // The Xsite channel always sits at the top of the main list.
    if (folder === 'all' || folder === 'channels') {
      const i = list.findIndex((d) => isXsiteUsername(d.username))
      if (i > 0) list = [list[i], ...list.slice(0, i), ...list.slice(i + 1)]
    }
    return list
  }, [sourceDialogs, folder, activeCustomFolder])

  /* Which underlying list the next page comes from (null = no more). */
  const moreTarget: boolean | null = folder === 'archived'
    ? (archivedHasMore ? true : null)
    : dialogsHasMore ? false
    : (folder === 'unread' || activeCustomFolder) && archivedHasMore ? true : null
  const client = clientRef.current
  const botInfo = useBotInfo(client, selected)
  const inlineMatch = !editing ? draft.match(/^@([A-Za-z0-9_]{3,})\s([\s\S]*)$/) : null
  // Editing a message that starts with "/" must not pop the bot
  // command panel (picking one would send it and strand the edit).
  const showCommands = !editing && botInfo.commands.length > 0 && (botCmdOpen || /^\/[\w]*$/.test(draft.trim()))
  const quickQuery = !editing && !showCommands && !(selected?.type === 'user' && selected.isBot)
    ? draft.trim().match(/^\/(\S*)$/)?.[1] : undefined
  const visibleMessages = useMemo(() => {
    const list = isSaved ? messages.filter((um) => savedMatch(um, savedFilter)) : messages
    // Date separators assume chronological order; realtime/optimistic
    // appends could land out of order and strand a separator mid-day.
    return [...list].sort((a, b) =>
      a.date.getTime() - b.date.getTime()
      || (a.msg?.id ?? Number.MAX_SAFE_INTEGER) - (b.msg?.id ?? Number.MAX_SAFE_INTEGER))
  }, [messages, isSaved, savedFilter])
  const loadedById = useMemo(() => {
    const map = new Map<number, Message>()
    for (const um of messages) if (um.msg) map.set(um.msg.id, um.msg)
    return map
  }, [messages])
  useEffect(() => {
    const client = clientRef.current
    if (!client || !selected) return
    const peer = selected
    const missing: number[] = []
    for (const um of messages) {
      const info = um.msg?.replyToMessage
      if (!info || info.origin !== 'same_chat' || info.id === null) continue
      const key = `${peer.id}:${info.id}`
      if (loadedById.has(info.id) || key in replyCache || replyFetchRef.current.has(key)) continue
      replyFetchRef.current.add(key)
      missing.push(info.id)
      if (missing.length >= 100) break
    }
    if (!missing.length) return
    client.getMessages(peer, missing)
      .then((found) => {
        setReplyCache((prev) => {
          const next = { ...prev }
          missing.forEach((id, i) => { next[`${peer.id}:${id}`] = found[i] ?? null })
          return next
        })
      })
      .catch(() => {
        /* Leave unresolved (generic label); allow a later retry. */
        for (const id of missing) replyFetchRef.current.delete(`${peer.id}:${id}`)
      })
  }, [messages, selected, loadedById, replyCache])
  const unreadIdx = unreadMark && selected && unreadMark.peerId === selected.id
    ? visibleMessages.findIndex((um) => um.msg !== null && um.msg.id > unreadMark.afterId)
    : -1
  const replyKb = (() => {
    for (let i = messages.length - 1; i >= 0; i--) {
      const m = messages[i].msg
      if (!m || m.isOutgoing) continue
      const mk = m.markup
      if (!mk) continue
      if (mk.type === 'reply') {
        const key = replyKeyboardKey(selected?.id ?? 0, m.id)
        return replyKbHiddenFor === key ? null : { key, rows: mk.buttons as unknown as RawBtn[][] }
      }
      if (mk.type === 'reply_hide') return null
    }
    return null
  })()
  const openUrlConfirm = (url: string) => {
    if (parseTgLink(url)) { void openTgLink(url); return }
    if (!/^https?:\/\//i.test(url)) { setError('ဒီလင့်ခ်ကို ဖွင့်လို့မရဘူး။'); return }
    setConfirm({ text: `လင့်ခ် ဖွင့်မလား?\n${url}`, action: () => { window.open(url, '_blank', 'noopener,noreferrer') } })
  }
  const typingHere = selected ? typingMap[selected.id] : undefined
  const isTyping = !isSaved && !!typingHere && typingHere.until > Date.now()
  const peerStatus = (): string => {
    if (!selected) return ''
    if (isSaved) return 'ကိုယ့်အတွက် သိမ်းထားတာ'
    if (isTyping) return typingHere?.label ?? 'စာရိုက်နေတယ်…'
    if (connShown) return connShown === 'offline' ? 'အင်တာနက် မရှိဘူး' : 'ချိတ်ဆက်နေတယ်…'
    if (selected.type === 'user') {
      const st = statusMap[selected.id]
      const status = st?.status ?? selected.status
      if (selected.isBot) return 'bot'
      if (status === 'online') return 'online'
      const last = st?.lastOnline ?? selected.lastOnline
      if (status === 'offline' && last) return `နောက်ဆုံး ${formatDialogTime(last)} က online`
      if (status === 'recently') return 'မကြာသေးခင်က online'
      if (status === 'within_week') return 'ဒီအပတ်ထဲ online'
      if (status === 'within_month') return 'ဒီလထဲ online'
      return selected.username ? `@${selected.username}` : ''
    }
    const parts: string[] = []
    if (selected.membersCount) parts.push(`${selected.membersCount.toLocaleString()} ${selected.chatType === 'channel' ? 'စာရင်းသွင်းသူ' : 'ယောက်'}`)
    if (selected.username) parts.push(`@${selected.username}`)
    return parts.join(' · ')
  }

  const searchMode = searchFocused || search.trim().length > 0
  const sheetTab: NavTab = sheet === 'settings' ? 'settings'
    : sheet === 'newchat'
      ? (returnSheet === 'settings' ? 'settings'
        : returnSheet === 'profile' ? 'profile'
        : returnSheet === 'news' ? 'news' : 'chats')
    : sheet === 'profile' ? 'profile' : sheet === 'phoosar' ? 'phoosar'
    : sheet === 'news' ? 'news' : 'chats'
  useEffect(() => {
    if (sheet !== 'peerinfo') lastNavTabRef.current = sheetTab
  }, [sheet, sheetTab])
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault()
        setSelected((cur) => (isMobileNavWidth(window.innerWidth) ? null : cur))
        setSearchFocused(true)
        setTimeout(() => searchInputRef.current?.focus(), 30)
      } else if (e.key === 'Escape' && searchMode) {
        setSearch(''); setSearchFocused(false); searchInputRef.current?.blur()
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [searchMode])

  /* Stickers/GIFs used to ignore the reply bar entirely: the sticker
     went out unquoted and the reply stayed armed for the next text.
     Consume it like every other send, and hand it back on failure. */
  const sendStickerNow = async (rawDoc: never) => {
    const client = getClient(); const peer = selected
    if (!client || !peer) return
    setEmojiOpen(false); cancelTyping(peer)
    const reply = replyForPeer(replyTo, peer.id)
    if (reply) setReplyTo(null)
    try {
      const d = rawDoc as unknown as { id: never; accessHash: never; fileReference: never }
      await client.sendMedia(peer, InputMedia.sticker({
        _: 'inputMediaDocument',
        id: { _: 'inputDocument', id: d.id, accessHash: d.accessHash, fileReference: d.fileReference },
      } as never), reply ? { replyTo: reply } : undefined)
    } catch (e) {
      if (reply && selectedIdRef.current === peer.id) setReplyTo((prev) => prev ?? reply)
      setError(errorToBurmese(e))
    }
  }
  const sendGifNow = async (item: { id: string; queryId: string }): Promise<boolean> => {
    const client = getClient(); const peer = selected
    if (!client || !peer) return false
    setEmojiOpen(false); cancelTyping(peer)
    const reply = replyForPeer(replyTo, peer.id)
    if (reply) setReplyTo(null)
    try {
      await client.call({
        _: 'messages.sendInlineBotResult', peer: peer.inputPeer,
        ...(reply ? { replyTo: { _: 'inputReplyToMessage', replyToMsgId: reply.id } } : {}),
        randomId: BigInt(Date.now()) * 1000n + BigInt(Math.floor(Math.random() * 1000)) as never,
        queryId: BigInt(item.queryId) as never, id: item.id,
      } as never)
      return true
    } catch (e) {
      if (reply && selectedIdRef.current === peer.id) setReplyTo((prev) => prev ?? reply)
      setError(errorToBurmese(e))
      return false
    }
  }
  const openMention = async (username: string) => {
    const client = getClient(); if (!client) return
    try { const peer = await client.getPeer(username.replace(/^@/, '')); void openChat(peer) }
    catch { setError('အဲဒီ username ကို ရှာမတွေ့ဘူး။') }
  }
  /* t.me links never leave the app (OS would open official Telegram):
     resolve username/message in-app, invite shows join preview sheet. */
  const openTgLink = async (url: string) => {
    const client = getClient(); if (!client) return
    const parsed = parseTgLink(url)
    const linkGen = ++tgLinkGenRef.current
    if (!parsed || parsed.kind === 'unknown') {
      setTgLinkSheet({ url, parsed: { kind: 'unknown' } }); return
    }
    try {
      if (parsed.kind === 'username') {
        const peer = await client.getPeer(parsed.username)
        if (tgLinkGenRef.current === linkGen) void openChat(peer)
        return
      }
      if (parsed.kind === 'message') {
        const peer = await client.getPeer(parsed.username)
        const msgs = await client.getMessages(peer, [parsed.messageId]).catch(() => null)
        if (tgLinkGenRef.current !== linkGen) return
        const m = Array.isArray(msgs) ? msgs[0] : null
        if (m) jumpToMessage(m); else void openChat(peer)
        return
      }
      if (parsed.kind === 'internal') {
        const peer = await client.getPeer(Number(`-100${parsed.chatId}`) as never).catch(() => null)
        if (tgLinkGenRef.current !== linkGen) return
        if (peer) {
          if (parsed.messageId) {
            const msgs = await client.getMessages(peer, [parsed.messageId]).catch(() => null)
            const m = Array.isArray(msgs) ? msgs[0] : null
            if (m) { jumpToMessage(m); return }
          }
          void openChat(peer); return
        }
        setTgLinkSheet({ url, parsed }); return
      }
      /* invite: preview first, join only on explicit tap */
      const gen = linkGen
      setTgLinkSheet({ url, parsed, busy: true })
      const preview = await client.getChatPreview(`https://t.me/+${parsed.hash}`)
      if (tgLinkGenRef.current !== gen) return
      const typeLabel = preview.type === 'channel' ? 'Channel' : 'Group'
      setTgLinkSheet({ url, parsed, title: preview.title,
        meta: `${typeLabel} · အဖွဲ့ဝင် ${preview.memberCount.toLocaleString()} ယောက်${preview.withApproval ? ' · ဝင်ခွင့် တောင်းရမယ်' : ''}` })
    } catch (e) {
      /* A failed preview for a sheet already closed/replaced must
         not reopen it; non-invite failures still show the sheet. */
      if (tgLinkGenRef.current !== linkGen) return
      setTgLinkSheet({ url, parsed, error: errorToBurmese(e) })
    }
  }
  const joinFromTgLink = async () => {
    const client = getClient(); const sheetState = tgLinkSheet
    /* Synchronous latch: busy is state, so a same-tick double tap
       imported the invite twice. */
    if (!client || !sheetState || sheetState.parsed.kind !== 'invite'
      || sheetState.busy || tgJoinBusyRef.current) return
    tgJoinBusyRef.current = true
    const gen = tgLinkGenRef.current
    setTgLinkSheet({ ...sheetState, busy: true, error: undefined })
    try {
      await client.call({ _: 'messages.importChatInvite', hash: sheetState.parsed.hash })
      if (tgLinkGenRef.current === gen) setTgLinkSheet(null)
      setNotice('ဝင်ပြီးပြီ။')
      void loadDialogs(client)
    } catch (e) {
      if (tgLinkGenRef.current === gen) {
        setTgLinkSheet({ ...sheetState, busy: false, error: errorToBurmese(e) })
      } else setError(errorToBurmese(e))
    } finally { tgJoinBusyRef.current = false }
  }
  /* Deep link (/ @name, /name, /+hash, /name/123): path survives the
     login screens untouched; once in main with a user, open it in-app
     and clean the URL back to /. */
  const deepLinkDoneRef = useRef(false)
  useEffect(() => {
    if (phase !== 'main' || !me || deepLinkDoneRef.current) return
    const parsed = parseDeepLinkPath(window.location.pathname)
    if (!parsed) { deepLinkDoneRef.current = true; return }
    deepLinkDoneRef.current = true
    window.history.replaceState(null, '', '/')
    void openTgLink(tgUrlForLink(parsed))
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [phase, me])
  const openHashtag = (tag: string) => {
    setSearch(tag.startsWith('#') ? tag : `#${tag}`)
    setSearchFocused(true)
    if (isMobileNavWidth(window.innerWidth)) setSelected(null)
    setTimeout(() => searchInputRef.current?.focus(), 30)
  }

  /* ---------- boot splash (reload must not flash the login form) ---------- */
  if (phase === 'checking' || phase === 'entering') {
    return (
      <div className="auth-wrap splash-wrap" role="status" aria-label="X Chat ဖွင့်နေတယ်">
        <div className="splash-box">
          <Logo />
          <h1>X Chat</h1>
          <p className="auth-tagline">Based on Telegram</p>
          {phase === 'entering' ? (<>
            <div className="spinner" aria-hidden="true" />
            <p className="auth-status entering-title">ဝင်နေတယ်…</p>
            <p className="auth-note splash-note">Chat တွေ တင်နေတယ်။ ကွန်ရက် နှေးရင် ခဏ ကြာနိုင်တယ်။</p>
            <button type="button" className="btn-ghost" onClick={() => setPhase('main')}>မစောင့်ဘဲ ဝင်မယ်</button>
          </>) : checkFailed ? (<>
            <p className="auth-status">အကောင့် စစ်လို့မရသေးဘူး။ အင်တာနက် စစ်ပြီး ပြန်စမ်းပါ။</p>
            <button type="button" className="btn-primary splash-retry"
              onClick={() => { setCheckFailed(false); setCheckSlow(false); setCheckRetry((n) => n + 1) }}>
              ပြန်စမ်းမယ်
            </button>
            <button type="button" className="btn-ghost" onClick={escapeToPhoneLogin}>ဖုန်းနံပါတ်နဲ့ ဝင်မယ်</button>
          </>) : (<>
            <div className="spinner" aria-hidden="true" />
            <p className="auth-status">ချိတ်ဆက်နေတယ်…</p>
            {checkSlow && (
              <button type="button" className="btn-ghost" onClick={escapeToPhoneLogin}>ကြာနေရင် ဖုန်းနံပါတ်နဲ့ ဝင်မယ်</button>
            )}
          </>)}
        </div>
      </div>
    )
  }

  /* ---------- auth screens ---------- */
  if (phase !== 'main') {
    return (
      <div className="auth-wrap">
        <div className="auth-card">
          <Logo />
          <h1>X Chat</h1>
          <p className="auth-tagline">Based on Telegram</p>
          <p className="auth-intro">သူငယ်ချင်းတွေနဲ့ စကားပြောဖို့ ကိုယ့်အကောင့်နဲ့ ဝင်လိုက်ပါ။</p>
          <AuthAccountSwitcher disabled={authBusy || phase === 'qr' || phase === 'code' || phase === 'password'} />
          {error && <div className="banner banner-error" role="alert">{error}</div>}
          {notice && <div className="banner banner-notice" role="status">{notice}</div>}
          {phase === 'setup' && (
            <form onSubmit={submitSetup} className="auth-form">
              <p className="auth-status">ဆက်သွားဖို့ အချက်အလက် နှစ်ခု လိုတယ်။ ထည့်ထားတာကို ဒီ device ထဲမှာပဲ သိမ်းထားမယ်။</p>
              <label>နံပါတ် (ID)
                <input inputMode="numeric" value={setupId} maxLength={15} onChange={(e) => { setSetupId(normalizeSetupId(e.target.value)); setError(null) }} placeholder="12345678" autoComplete="off" />
              </label>
              <label>လျှို့ဝှက်ကုဒ်
                <span className="password-wrap">
                  <input type={showSetupHash ? 'text' : 'password'} value={setupHash} onChange={(e) => { setSetupHash(e.target.value); setError(null) }} placeholder="လျှို့ဝှက်ကုဒ်" autoComplete="off" />
                  <button type="button" className="password-eye" aria-pressed={showSetupHash}
                    aria-label={showSetupHash ? 'လျှို့ဝှက်ကုဒ် ဖျောက်မယ်' : 'လျှို့ဝှက်ကုဒ် ပြမယ်'}
                    onClick={(e) => { e.preventDefault(); setShowSetupHash((v) => !v) }}><IconEye /></button>
                </span>
              </label>
              <button type="submit" className="btn-primary" disabled={!normalizeSetupId(setupId) || !setupHash.trim()}>ဆက်သွားမယ်</button>
            </form>
          )}
          {phase === 'phone' && (
            <form onSubmit={submitPhone} className="auth-form">
              <label>ဖုန်းနံပါတ်
                <input type="tel" inputMode="tel" value={phone} disabled={authBusy}
                  onChange={(e) => { setPhone(e.target.value); setError(null) }}
                  placeholder="09xxxxxxxxx" autoComplete="tel" autoFocus />
                <span className="hint">09 နဲ့ စတဲ့ နံပါတ်လည်း ရတယ်။ တခြားနိုင်ငံဆိုရင် နိုင်ငံကုဒ် ထည့်ပါ။</span>
                {phone.trim() && phone.trim() !== '+95' && loginPhoneError(phone) && (
                  <span className="hint hint-error">{loginPhoneError(phone)}</span>
                )}
              </label>
              <button type="submit" className="btn-primary"
                disabled={authBusy || !phone.trim() || phone.trim() === '+95' || !!loginPhoneError(phone)}>
                {authBusy ? 'ပို့နေတယ်…' : 'အတည်ပြုကုဒ် ပို့မယ်'}
              </button>
              {authBusy && authSlow && <p className="auth-note">ကွန်ရက် နှေးနေလို့ ကြာနေနိုင်တယ်၊ ခဏစောင့်ပါ။</p>}
              {authBusy && <button type="button" className="btn-ghost" onClick={cancelAuth}>ရပ်မယ်</button>}
              <p className="auth-note"><IconLock /> ကုဒ်ကို Telegram app ထဲမှာပဲ ရမယ်။ ကုဒ်ကို ဘယ်သူ့ကိုမှ မပြောပါနဲ့။</p>
              <div className="auth-divider"><span>သို့မဟုတ်</span></div>
              <button type="button" className="btn-secondary" disabled={authBusy} onClick={() => void startQrLogin()}>
                <IconQr /> QR ဖြင့် ဝင်မယ်
              </button>
            </form>
          )}
          {phase === 'qr' && (
            <div className="auth-form qr-box">
              {qrScanned ? <p className="auth-status qr-scanned">Scan လုပ်ပြီးပြီ။ Login အတည်ပြုနေတယ်…</p>
                : qrImage && qrSecondsLeft !== 0 ? (<>
                  <img className="qr-image" src={qrImage} alt="Login QR code" width={264} height={264} />
                  <p className="qr-expiry">
                    {qrSecondsLeft !== null && qrSecondsLeft > 0
                      ? `QR သက်တမ်း ${qrSecondsLeft} စက္ကန့် ကျန်တယ် — ကုန်ရင် အလိုအလျောက် အသစ်လဲပေးမယ်`
                      : 'QR အသစ် ထုတ်နေတယ်…'}
                  </p>
                  <span className="sr-only" role="status">
                    {qrSecondsLeft !== null && qrSecondsLeft <= 0 ? 'QR သက်တမ်းကုန်လို့ အသစ် ထုတ်နေတယ်။' : ''}
                  </span>
                </>) : qrFailed ? (
                  <button type="button" className="btn-primary" onClick={() => void startQrLogin()}>QR အသစ် ပြန်ထုတ်မယ်</button>
                ) : <div className="qr-loading" role="status">{qrImage ? 'QR သက်တမ်းကုန်လို့ အသစ် ထုတ်နေတယ်…' : 'QR code ထုတ်နေတယ်…'}</div>}
              <ol className="qr-steps">
                <li>ဖုန်းမှာ Telegram app ကိုဖွင့်ပါ</li>
                <li>Settings → Devices → <strong>Link Desktop Device</strong> ကို နှိပ်ပါ</li>
                <li>ဒီ QR code ကို scan လုပ်ပါ</li>
              </ol>
              <p className="auth-note"><IconLock /> ဒီ QR ကို ကိုယ်တိုင်ပဲ scan လုပ်ပါ။ Screenshot ရိုက်ပြီး ဘယ်သူ့ကိုမှ မပို့ပါနဲ့။</p>
              <button type="button" className="btn-ghost" onClick={backToPhoneLogin}>ဖုန်းနံပါတ်ဖြင့် ဝင်မယ်</button>
            </div>
          )}
          {phase === 'code' && (
            <form onSubmit={submitCode} className="auth-form">
              {sentPhone && <p className="auth-status">{maskPhone(sentPhone)} ကို ပို့ထားတဲ့ ကုဒ် ထည့်ပါ။ ကုဒ်ကို ဘယ်သူ့ကိုမှ မပြောပါနဲ့။</p>}
              <label>အတည်ပြုကုဒ်
                <input inputMode={isTextCodeType(codeType) ? 'text' : 'numeric'} value={code}
                  maxLength={expectedCodeLength(codeType, codeLength) ?? (isTextCodeType(codeType) ? 64 : 10)} disabled={authBusy}
                  onChange={(e) => { setCode(normalizeAuthCode(e.target.value, codeType, codeLength)); setError(null) }}
                  placeholder={isTextCodeType(codeType) ? 'SMS ထဲက စာလုံး' : '12345'} autoComplete="one-time-code" autoFocus />
                {expectedCodeLength(codeType, codeLength) !== null && code.length > 0
                  && !codeComplete(code, codeType, codeLength) && (
                  <span className="hint">ဂဏန်း {expectedCodeLength(codeType, codeLength)} လုံး အပြည့်ထည့်ပါ။</span>
                )}
              </label>
              <button type="submit" className="btn-primary" disabled={authBusy || !codeComplete(code, codeType, codeLength)}>{authBusy ? 'စစ်နေတယ်…' : 'Login ဝင်မယ်'}</button>
              {authBusy && authSlow && <p className="auth-note">ကွန်ရက် နှေးနေလို့ ကြာနေနိုင်တယ်၊ ခဏစောင့်ပါ။</p>}
              {canResend ? (
                <button type="button" className="btn-ghost" disabled={authBusy || resendWait > 0}
                  onClick={() => void resendCode()}>
                  {resendWait > 0 ? `ကုဒ် ပြန်ပို့ဖို့ ${resendWait} စက္ကန့် စောင့်ပါ` : 'ကုဒ် မရရင် ပြန်ပို့မယ်'}
                </button>
              ) : (
                <p className="auth-note">နောက်ထပ် ကုဒ်ပို့နည်း မရှိတော့ဘူး။ ဖုန်းနံပါတ်ကနေ ပြန်စပါ။</p>
              )}
              <button type="button" className="btn-ghost" onClick={leaveAuthToPhone}>
                {authBusy ? 'ရပ်ပြီး ဖုန်းနံပါတ်နဲ့ ပြန်ဝင်မယ်' : 'ဖုန်းနံပါတ် ပြန်ပြောင်းမယ်'}
              </button>
            </form>
          )}
          {phase === 'password' && (
            <form onSubmit={submitPassword} className="auth-form">
              <label>နှစ်ဆင့်ခံ လုံခြုံရေး password
                {passwordHint && <span className="hint">အရိပ်အမြွက်: {passwordHint}</span>}
                <span className="password-wrap">
                  <input type={showPassword ? 'text' : 'password'} value={password} disabled={authBusy}
                    onChange={(e) => { setPassword(e.target.value); setError(null) }}
                    autoComplete="current-password" autoFocus />
                  <button type="button" className="password-eye" aria-pressed={showPassword} disabled={authBusy}
                    aria-label={showPassword ? 'Password ဖျောက်မယ်' : 'Password ပြမယ်'}
                    onClick={(e) => { e.preventDefault(); setShowPassword((v) => !v) }}><IconEye /></button>
                </span>
              </label>
              <button type="submit" className="btn-primary" disabled={authBusy || !password}>{authBusy ? 'စစ်နေတယ်…' : 'အတည်ပြုမယ်'}</button>
              {authBusy && authSlow && <p className="auth-note">ကွန်ရက် နှေးနေလို့ ကြာနေနိုင်တယ်၊ ခဏစောင့်ပါ။</p>}
              <p className="auth-note">Password မေ့နေရင် Telegram app ရဲ့ Settings → Privacy and Security မှာ ပြန်သတ်မှတ်နိုင်တယ်။</p>
              <button type="button" className="btn-ghost" onClick={leaveAuthToPhone}>
                {authBusy ? 'ရပ်ပြီး ဖုန်းနံပါတ်နဲ့ ပြန်ဝင်မယ်' : 'ဖုန်းနံပါတ်နဲ့ ပြန်ဝင်မယ်'}
              </button>
            </form>
          )}
        </div>
      </div>
    )
  }

  /* ---------- main UI ---------- */
  /* The editor's pick list must include archived chats: opening the
     manager before ever visiting an archived-reading tab left them
     unpickable, and already-picked ones showed as unnamed rows. */
  const openFolderManager = () => {
    setFolderManagerOpen(true)
    if (archivedDialogs === null) void loadArchived()
  }
  const folders: { id: Folder; label: string }[] = [
    { id: 'all', label: 'အားလုံး' }, { id: 'personal', label: 'ပုဂ္ဂိုလ်ရေး' },
    { id: 'groups', label: 'အုပ်စု' }, { id: 'channels', label: 'ချန်နယ်' },
    { id: 'unread', label: 'မဖတ်ရသေး' }, { id: 'archived', label: 'သိမ်းထားတဲ့ chat' },
    ...customFolders.map((f) => ({ id: `custom:${f.id}` as Folder, label: f.title })),
  ]
  const openMenu = (e: React.MouseEvent, data: { msg?: Message; dialog?: DialogItem }) => {
    e.preventDefault(); e.stopPropagation()
    setMenu({ x: Math.min(e.clientX, window.innerWidth - 240), y: Math.min(e.clientY, window.innerHeight - 380), ...data })
  }
  const translateNow = async (msg: Message, lang: string) => {
    if (!client) return
    const key = `m${msg.chat.id}:${msg.id}`
    setTranslateLang(lang)
    try { localStorage.setItem('xchat-translate-lang', lang) } catch { /* ignore */ }
    setTranslatingKey(key)
    try {
      const res = await client.translateMessage({ message: msg, toLanguage: lang })
      const text = res?.text?.trim()
      if (!text) { setError('ဒီမက်ဆေ့ချ်ကို ဘာသာပြန်လို့ မရဘူး။'); return }
      setTranslations((prev) => ({ ...prev, [key]: { text, lang } }))
    } catch (e) {
      setError(errorToBurmese(e))
    } finally { setTranslatingKey(null) }
  }

  const longPressProps = (data: { msg?: Message; dialog?: DialogItem }) => {
    /* Holding a button/link/control inside the bubble (reaction chip,
       poll option, media controls…) must not also pop the message menu —
       the click on release would then fire under the open menu. The
       dialog row itself is a button, so only inner controls are skipped. */
    const onInnerControl = (e: React.SyntheticEvent) => {
      const hit = (e.target as HTMLElement).closest(
        'button, a, input, textarea, select, video, audio, [data-no-longpress]')
      return !!hit && hit !== e.currentTarget
    }
    const clear = () => { if (longPressRef.current) clearTimeout(longPressRef.current) }
    return {
      onContextMenu: (e: React.MouseEvent) => { if (!onInnerControl(e)) openMenu(e, data) },
      onTouchStart: (e: React.TouchEvent) => {
        clear()
        if (e.touches.length !== 1 || onInnerControl(e)) return
        const t = e.touches[0]
        longPressRef.current = setTimeout(() => {
          setMenu({ x: Math.min(t.clientX, window.innerWidth - 240), y: Math.min(t.clientY, window.innerHeight - 380), ...data })
        }, 520)
      },
      onTouchEnd: clear,
      onTouchMove: clear,
      onTouchCancel: clear,
    }
  }

  return (
    <div className={`app ${selected ? 'chat-open' : ''}`}>
      <aside className="sidebar">
        <header className="sidebar-header">
          <div className="sidebar-title">
            <strong>X Chat</strong>
            <span className="me-name">
              {connShown ? (connShown === 'offline' ? 'အင်တာနက် မရှိဘူး' : 'ချိတ်ဆက်နေတယ်…') : (me?.displayName ?? '')}
            </span>
          </div>
          {canFullscreen() && !isStandalone() && (
            <button type="button" className="icon-btn" title={isFullscreen ? 'အပြည့်မျက်နှာပြင် ထွက်မယ်' : 'အပြည့်မျက်နှာပြင်'}
              aria-label={isFullscreen ? 'အပြည့်မျက်နှာပြင် ထွက်မယ်' : 'အပြည့်မျက်နှာပြင်'}
              onClick={() => void toggleFullscreen()}><IconExpand compress={isFullscreen} /></button>
          )}
          <button type="button" className="icon-btn" title="ပြန်တင်မယ်" aria-label="Chat စာရင်း ပြန်တင်မယ်" onClick={() => client && loadDialogs(client)}><IconRefresh /></button>
        </header>

        {installEvent && !installHintDismissed && !isStandalone() && (
          <div className="install-hint">
            <span>App အဖြစ် ထည့်ထားရင် အပြည့်မျက်နှာပြင်နဲ့ ချက်ချင်း ပွင့်မယ်</span>
            <button type="button" className="btn-secondary install-hint-btn" onClick={() => void installApp()}>ထည့်မယ်</button>
            <button type="button" className="clear-btn" aria-label="ပိတ်မယ်" onClick={() => {
              setInstallHintDismissed(true); localStorage.setItem('xchat-install-hint', 'dismissed')
            }}><IconClose /></button>
          </div>
        )}
        {client && me && storiesReady && (
          // Kept mounted (just hidden) while searching: unmounting threw
          // away the loaded stories/avatars, so cancelling search flashed
          // skeletons and refetched everything.
          <div className={searchMode ? 'stories-hidden' : undefined} aria-hidden={searchMode || undefined}>
            {/* key: account switch must not show the previous account's
                story rings while the new list loads. */}
            <StoriesRow key={me.id} client={client} me={me} onError={setError} onNotice={setNotice} />
          </div>
        )}
        <div className="search-box">
          <IconSearch />
          <input ref={searchInputRef} className="global-search-input" value={search}
            onChange={(e) => setSearch(e.target.value)}
            onFocus={() => setSearchFocused(true)}
            onKeyDown={(e) => {
              if (e.key === 'Escape') { setSearch(''); setSearchFocused(false); (e.target as HTMLInputElement).blur() }
            }}
            placeholder="ရှာမယ်" aria-label="ရှာမယ်" autoCapitalize="none" autoCorrect="off" />
          {!search && <VoiceSearchButton onText={(t) => { setSearch(t); setSearchFocused(true) }} />}
          {search && <button type="button" className="clear-btn" onClick={() => setSearch('')} aria-label="ရှင်းမယ်"><IconClose /></button>}
          {searchMode && (
            <button type="button" className="search-cancel"
              onClick={() => { setSearch(''); setSearchFocused(false); searchInputRef.current?.blur() }}>
              ပယ်မယ်
            </button>
          )}
        </div>

        <nav className={`folder-tabs${searchMode ? ' folder-tabs-hidden' : ''}`}
          aria-label="Chat အမျိုးအစား" aria-hidden={searchMode || undefined}>
          {folders.map((f) => (
            <button key={f.id} type="button" data-folder-tab title={f.label}
              aria-pressed={folder === f.id}
              className={`folder-tab ${folder === f.id ? 'active' : ''}`}
              onClick={() => { setFolder(f.id); if ((f.id === 'archived' || f.id === 'unread' || f.id.startsWith('custom:')) && archivedDialogs === null) void loadArchived() }}>
              <span className="folder-tab-label">{f.label}</span>
              {f.id === 'unread' && [...dialogs, ...(archivedDialogs ?? [])].some(isUnreadRow) && <span className="folder-dot" />}
              {f.id.startsWith('custom:') && [...dialogs, ...(archivedDialogs ?? [])].some((d) => {
                const cf = customFolders.find((x) => `custom:${x.id}` === f.id)
                return cf ? folderMatches(cf, d) && (d.unread > 0 || d.manuallyUnread) : false
              }) && <span className="folder-dot" />}
            </button>
          ))}
          <button type="button" className="folder-tab folder-manage-tab" aria-label="Folder များ စီမံမယ်"
            title="Folder များ စီမံမယ်" onClick={openFolderManager}>
            <svg width={16} height={16} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.8} strokeLinecap="round"><path d="M12 5v14M5 12h14" /></svg>
            Folder
          </button>
        </nav>

        {error && <div className="banner banner-error banner-inline">{error}</div>}
        {notice && <div className="banner banner-notice banner-inline">{notice}</div>}
        {checkFailed && !me && (
          <div className="banner banner-error banner-inline dialogs-error">
            <span>အကောင့် စစ်လို့မရသေးဘူး။ အင်တာနက် စစ်ပြီး ပြန်စမ်းပါ။</span>
            <button type="button" className="btn-ghost dialogs-retry"
              onClick={() => { setCheckFailed(false); setCheckSlow(false); setCheckRetry((n) => n + 1) }}>ပြန်စမ်းမယ်</button>
            <button type="button" className="btn-ghost dialogs-retry" onClick={escapeToPhoneLogin}>ဖုန်းနံပါတ်နဲ့ ဝင်မယ်</button>
          </div>
        )}
        {checkSlow && !checkFailed && !me && (
          <div className="banner banner-notice banner-inline dialogs-error">
            <span>ချိတ်ဆက်တာ ကြာနေတယ်။ ခဏစောင့်ပါ (သို့) ဖုန်းနံပါတ်နဲ့ ဝင်ပါ။</span>
            <button type="button" className="btn-ghost dialogs-retry" onClick={escapeToPhoneLogin}>ဖုန်းနံပါတ်နဲ့ ဝင်မယ်</button>
          </div>
        )}
        {dialogsError && (
          <div className="banner banner-error banner-inline dialogs-error">
            <span>{dialogsError}</span>
            <button type="button" className="btn-ghost dialogs-retry" disabled={dialogsLoading || archivedLoading}
              onClick={() => {
                if (folder === 'archived' && archivedDialogs === null) void loadArchived()
                else if (client) void loadDialogs(client)
              }}>ပြန်တင်မယ်</button>
          </div>
        )}

        {searchMode && client ? (
          <div className="dialog-list search-list">
            <GlobalSearchPanel
              key={me?.id ?? 'none'}
              client={client}
              accountId={me?.id ?? null}
              query={search}
              dialogs={filteredDialogs}
              folderLabel={folders.find((f) => f.id === folder)?.label ?? ''}
              onQueryChange={(q) => { setSearch(q); setSearchFocused(true) }}
              onOpenChat={(peer) => { setSearch(''); setSearchFocused(false); void openChat(peer) }}
              onOpenMessage={(m) => { setSearch(''); setSearchFocused(false); jumpToMessage(m) }}
              onMarkRead={(peer) => {
                client.readHistory(peer).catch(() => {})
                { const read = (list: DialogItem[]) => list.map((d) => (d.peerId === peer.id ? { ...d, unread: 0, manuallyUnread: false, mentions: 0 } : d))
      setDialogs(read); setArchivedDialogs((prev) => (prev ? read(prev) : prev)) }
                setNotice('ဖတ်ပြီးလို့ မှတ်ထားပြီ။')
              }}
            />
          </div>
        ) : (
        <div className="dialog-list" ref={dialogListRef} onScroll={(e) => {
          const el = e.currentTarget
          const top = el.scrollTop
          // Accumulate same-direction travel (navcore): a per-event
          // delta check never fired on slow steady scrolls.
          const step = fabScrollStep(fabScrollRef.current, top)
          fabScrollRef.current = step.state
          if (step.hidden !== null) setFabsHidden(step.hidden)
          // Scrolling closes any open swipe row (it used to stay open
          // off-screen and greet you still open on return).
          window.dispatchEvent(new CustomEvent('xchat-swipe-open', { detail: '' }))
          if (moreTarget !== null && el.scrollHeight - top - el.clientHeight < 480) {
            void loadMoreDialogs(moreTarget)
          }
        }}>
          {dialogs.length === 0 && folder === 'all' && cachedRows.length > 0 && cachedRows.map((r) => (
            <div key={r.peerId} className="dialog-row cached-row" aria-hidden="true">
              <span className="avatar avatar-initials" style={{ width: 48, height: 48 }}>{r.name.slice(0, 1)}</span>
              <span className="dialog-main">
                <span className="dialog-top"><span className="dialog-name">{r.name}</span>
                  {r.date > 0 && <span className="dialog-time">{formatDialogTime(new Date(r.date))}</span>}</span>
                <span className="dialog-bottom"><span className="dialog-preview">{rewriteTgLinksInText(r.preview, 'display')}</span>
                  {r.unread > 0 && <span className={`unread-badge ${r.muted ? 'muted' : ''}`}>{r.unread > 99 ? '99+' : r.unread}</span>}</span>
              </span>
            </div>
          ))}
          {(dialogsLoading || !me || (folder === 'archived' && archivedLoading)) && sourceDialogs.length === 0 && cachedRows.length === 0 && (
            <div className="dialog-skeleton" aria-label="Chat တွေ တင်နေတယ်">
              {[0, 1, 2, 3, 4, 5].map((i) => (
                <div key={i} className="skeleton-row">
                  <span className="skeleton-avatar" />
                  <span className="skeleton-lines"><span className="skeleton-line skeleton-line-name" /><span className="skeleton-line skeleton-line-preview" /></span>
                </div>
              ))}
            </div>
          )}
          {shouldShowFolderEmpty({ hasMe: !!me, dialogsLoading, archivedLoading, folder, filteredCount: filteredDialogs.length }) && (
            <p className="list-status">{folder === 'archived' ? 'သိမ်းထားတဲ့ chat မရှိဘူး'
              : activeCustomFolder ? 'ဒီ folder ထဲမှာ chat မရှိသေးဘူး'
              : folder === 'personal' ? 'ပုဂ္ဂိုလ်ရေး chat မရှိသေးဘူး — Bot တွေက ဒီမှာ မပါဘူး၊ အားလုံးထဲမှာ ကြည့်ပါ'
              : folder === 'groups' ? 'အုပ်စု chat မရှိသေးဘူး'
              : folder === 'channels' ? 'ချန်နယ် မရှိသေးဘူး'
              : folder === 'unread' ? 'မဖတ်ရသေးတာ မရှိဘူး — အကုန် ဖတ်ပြီးပြီ'
              : 'Chat မရှိသေးဘူး — အောက်က ခလုတ်နဲ့ chat အသစ် စလို့ရတယ်'}</p>
          )}
          {client && (folder === 'all' || folder === 'channels') && !dialogsLoading && (
            <XsiteRow client={client}
              memberKnown={dialogs.some((d) => isXsiteUsername(d.username))
                || (archivedDialogs?.some((d) => isXsiteUsername(d.username)) ?? false)}
              active={isXsiteUsername(selected?.username)}
              onOpenChat={(peer) => void openChat(peer)} />
          )}
          {filteredDialogs.map((d) => {
            const typing = d.peerId !== me?.id && typingMap[d.peerId] && typingMap[d.peerId].until > Date.now() ? typingMap[d.peerId].label : null
            const draftText = draftPreview(drafts[d.peerId])
            const readAction = {
              id: 'read',
              label: readToggleAction(d.unread, d.manuallyUnread) === 'read' ? 'ဖတ်ပြီးပြီ' : 'မဖတ်ရသေး',
              icon: readToggleAction(d.unread, d.manuallyUnread) === 'read' ? <IconRead /> : <IconUnread />,
              tone: 'accent' as const,
              onAction: () => void dialogAction(d, readToggleAction(d.unread, d.manuallyUnread)),
            }
            const archiveAction = {
              id: 'archive',
              label: d.archived ? 'ပြန်ထုတ်မယ်' : 'သိမ်းမယ်',
              icon: <IconArchive />,
              tone: 'archive' as const,
              onAction: () => void dialogAction(d, archiveToggleAction(d.archived)),
            }
            return (
              <SwipeRow key={d.peerId} rowId={String(d.peerId)}
                leading={[readAction]} fullLeading={readAction}
                fullTrailing={archiveAction}
                trailing={[
                  { id: 'pin', label: d.pinned ? 'ပင်ဖြုတ်မယ်' : 'ပင်ထိုးမယ်', icon: <IconPinBig />,
                    onAction: () => void dialogAction(d, d.pinned ? 'unpin' : 'pin') },
                  { id: 'mute', label: d.muted ? 'အသံဖွင့်မယ်' : 'အသံပိတ်မယ်',
                    icon: d.muted ? <IconSound /> : <IconMuteBig />,
                    onAction: () => void dialogAction(d, d.muted ? 'unmute' : 'mute') },
                  archiveAction,
                ]}>
              <button type="button"
                className={`dialog-row ${selected?.id === d.peerId ? 'active' : ''} ${(d.unread > 0 || d.manuallyUnread) && !d.muted ? 'has-unread' : ''}`}
                aria-current={selected?.id === d.peerId ? 'true' : undefined}
                onClick={() => openChat(d.peer)} {...longPressProps({ dialog: d })}>
                <span className="avatar-wrap">
                  {d.peerId === me?.id
                    ? <span className="avatar avatar-initials saved-avatar" style={{ width: 48, height: 48 }} aria-hidden="true">
                        <svg width={22} height={22} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round"><path d="M6 3h12v18l-6-4.5L6 21Z" /></svg>
                      </span>
                    : <Avatar client={client} peer={d.peer} />}
                  {d.peer.type === 'user' && (statusMap[d.peerId]?.status ?? d.peer.status) === 'online' && (
                    <><span className="online-dot" aria-hidden="true" /><span className="sr-only">အွန်လိုင်း ရှိနေတယ်</span></>
                  )}
                </span>
                <span className="dialog-main">
                  <span className="dialog-top">
                    <span className="dialog-name-wrap"><span className="dialog-name">{d.peerId === me?.id ? 'သိမ်းထားတဲ့စာများ' : d.name}</span><PeerBadges peer={d.peer} client={client} /></span>
                    {d.muted && <span className="pin-icon" role="img" aria-label="အသံ ပိတ်ထားတယ်" title="အသံ ပိတ်ထားတယ်"><IconMute /></span>}
                    {d.pinned && <span className="pin-icon" role="img" aria-label="ပင်ထိုးထားတယ်" title="ပင်ထိုးထားတယ်"><IconPin /></span>}
                    {d.lastMessage?.isOutgoing && !draftText && d.kind !== 'channel' && (() => {
                      const seen = d.lastMessage.id <= Math.max(d.lastReadOut, readOutMap[d.peerId] ?? 0)
                      return (
                        <span className={`dialog-tick ${seen ? 'read' : ''}`} role="img"
                          aria-label={seen ? 'ဖတ်ပြီးပြီ' : 'ပို့ပြီးပြီ'}>
                          <IconCheck double={seen} />
                        </span>
                      )
                    })()}
                    {d.lastMessage && <span className="dialog-time">{formatDialogTime(d.lastMessage.date)}</span>}
                  </span>
                  <span className="dialog-bottom">
                    <span className={`dialog-preview ${typing ? 'typing-text' : ''}`}>
                      {typing ?? (draftText
                        ? <><span className="draft-label">မပို့ရသေး: </span>{draftText}</>
                        : <>{previewSenderPrefix({ kind: d.kind, isOutgoing: d.lastMessage?.isOutgoing, senderName: d.lastMessage?.sender?.displayName, senderId: d.lastMessage?.sender?.id, peerId: d.peerId })}{messagePreview(d.lastMessage)}</>)}
                    </span>
                    {d.mentions > 0 && <span className={`mention-badge ${d.muted ? 'muted' : ''}`} role="img" aria-label={`ကိုယ့်ကို ခေါ်ထားတာ ${d.mentions} ခု`}>@</span>}
                    {(d.unread > 0 || d.manuallyUnread) && (
                      <>
                        <span className="sr-only">{d.unread > 0 ? `မဖတ်ရသေး ${d.unread} ခု` : 'မဖတ်ရသေးလို့ အမှတ်ခြစ်ထားတယ်'}</span>
                        <span className={`unread-badge ${d.muted ? 'muted' : ''}`} aria-hidden="true">{d.unread > 99 ? '99+' : d.unread || '•'}</span>
                      </>
                    )}
                  </span>
                </span>
              </button>
              </SwipeRow>
            )
          })}
          {moreTarget !== null && (
            <div className="dialog-more">
              {moreError && <p className="dialog-more-error" role="alert">{moreError}</p>}
              <button type="button" className="dialog-more-btn" disabled={loadingMore}
                onClick={() => void loadMoreDialogs(moreTarget)}>
                {loadingMore ? 'Chat တွေ တင်နေတယ်…' : moreError ? 'ပြန်တင်မယ်' : 'နောက်ထပ် chat တွေ ပြမယ်'}
              </button>
            </div>
          )}
        </div>
        )}
      </aside>

      <main className="chat-pane" ref={chatPaneRef}
        onTouchStart={(e) => {
          const t = e.touches[0]
          edgeSwipeRef.current = (selected && isMobileNavWidth(window.innerWidth) && t.clientX < 28)
            ? { x: t.clientX, y: t.clientY, dx: 0 } : null
        }}
        onTouchMove={(e) => {
          const s0 = edgeSwipeRef.current
          const el = chatPaneRef.current
          if (!s0 || !el) return
          const t = e.touches[0]
          const dx = t.clientX - s0.x
          if (dx > 6 && Math.abs(t.clientY - s0.y) < 60) {
            s0.dx = dx
            el.style.transition = 'none'
            el.style.transform = `translateX(${Math.min(dx * 0.65, 180)}px)`
          }
        }}
        onTouchEnd={() => {
          const s0 = edgeSwipeRef.current
          const el = chatPaneRef.current
          edgeSwipeRef.current = null
          if (!el) return
          el.style.transition = 'transform 0.22s ease'
          el.style.transform = ''
          if (s0 && s0.dx > 90) setSelected(null)
          setTimeout(() => { el.style.transition = '' }, 240)
        }}>
        {!selected ? (
          <div className="chat-empty"><Logo /><p>စကားပြောဖို့ chat တစ်ခု ရွေးပါ</p></div>
        ) : (
          <>
            <header className="chat-header">
              <button type="button" className="icon-btn back-btn" title="နောက်သို့" aria-label="Chat စာရင်းသို့ နောက်ပြန်သွားမယ်" onClick={() => setSelected(null)}><IconBack /></button>
              <button type="button" className="chat-header-btn" onClick={() => setSheet('peerinfo')}>
                {isSaved
                  ? <span className="avatar avatar-initials saved-avatar" style={{ width: 40, height: 40 }} aria-hidden="true">
                      <svg width={19} height={19} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round"><path d="M6 3h12v18l-6-4.5L6 21Z" /></svg>
                    </span>
                  : <Avatar client={client} peer={selected} size={40} />}
                <span className="chat-header-main">
                  <strong className="chat-header-name"><span className="chat-header-name-text">{isSaved ? 'သိမ်းထားတဲ့စာများ' : selected.displayName}</span>{!isSaved && <PeerBadges peer={selected} client={client} />}</strong>
                  <span className={isTyping ? 'typing-text' : ''}>{peerStatus()}</span>
                </span>
              </button>
              {selected.type === 'user' && !selected.isBot && !isSaved && (
                <>
                  <button type="button" className="icon-btn" title="အသံ ခေါ်မယ်" aria-label="အသံ ခေါ်မယ်"
                    onClick={() => void startCall(selected, false)}><IconPhone size={19} /></button>
                  <button type="button" className="icon-btn" title="ဗီဒီယို ခေါ်မယ်" aria-label="ဗီဒီယို ခေါ်မယ်"
                    onClick={() => void startCall(selected, true)}><IconVideoCall size={20} /></button>
                </>
              )}
              <button type="button" className="icon-btn header-clock-btn" title="အချိန်သတ်မှတ်ထားတာများ"
                aria-label={(scheduledCounts[selected.id] ?? 0) > 0
                  ? `အချိန်သတ်မှတ်ထားတာများ၊ ${scheduledCounts[selected.id]} ခု စောင့်နေတယ်`
                  : 'အချိန်သတ်မှတ်ထားတာများ'} onClick={() => setScheduledOpen(true)}>
                <IconClock size={20} />
                {(scheduledCounts[selected.id] ?? 0) > 0 && (
                  <span className="header-clock-badge" aria-hidden="true">{scheduledCounts[selected.id]}</span>
                )}
              </button>
              <button type="button" className="icon-btn" title="ဒီ chat ထဲ ရှာမယ်" aria-label="ဒီ chat ထဲ ရှာမယ်"
                aria-pressed={inChatSearch !== null}
                onClick={() => setInChatSearch(inChatSearch === null ? '' : null)}><IconSearch /></button>
            </header>
            {(notice || error) && (
              <div className={`chat-toast ${error ? 'chat-toast-error' : ''}`} role="status">
                <span>{error ?? notice}</span>
                <button type="button" className="clear-btn" aria-label="ပိတ်မယ်"
                  onClick={() => { setNotice(null); setError(null) }}><IconClose /></button>
              </div>
            )}
            {connShown && connPillLabel(connShown) && (
              <div className="conn-pill" role="status">{connPillLabel(connShown)}{messages.some((m) => m.queued) ? ` · ပို့ဖို့ စောင့်နေတာ ${messages.filter((m) => m.queued).length} ခု` : ''}</div>
            )}
            {inChatSearch !== null && client && (
              <InChatSearchPanel
                client={client} peer={selected}
                initialQuery={inChatSearch}
                onJump={(m) => jumpToMessage(m)}
                onJumpDate={(d) => void openChat(selected, d)}
                onClose={() => setInChatSearch(null)}
              />
            )}
            {client && inChatSearch === null && (
              <PinnedBar client={client} peer={selected} onJump={(m) => jumpToMessage(m)} />
            )}
            {isSaved && (
              <SavedFilterBar version={tagVer} filter={savedFilter} onChange={setSavedFilter} />
            )}
            {viewingOld && (
              <button type="button" className="btn-secondary back-to-latest"
                onClick={() => void openChat(selected)}>
                နောက်ဆုံး မက်ဆေ့ချ်များသို့ ပြန်သွားမယ် ↓
              </button>
            )}
            <div className="messages-wrap">
            {floatDate && <div className="float-date-pill" aria-hidden="true"><span>{floatDate}</span></div>}
            <div className="messages" ref={scrollRef} onScroll={onScrollMessages}>
              {historyLoading && visibleMessages.length === 0 && (
                <div className="msg-skeleton" role="status" aria-label="မက်ဆေ့ချ်တွေ တင်နေတယ်">
                  {[
                    ['in', '58%'], ['in', '42%'], ['out', '64%'], ['in', '70%'],
                    ['out', '38%'], ['out', '52%'], ['in', '46%'], ['out', '60%'],
                  ].map(([side, w], i) => (
                    /* Saved is all-outgoing: incoming skeleton bubbles on
                       the left read as another person's messages (#31). */
                    <div key={i} className={`msg-skeleton-row ${isSaved ? 'out' : side}`} aria-hidden="true">
                      <span className="msg-skeleton-bubble" style={{ width: w }}>
                        <span className="skeleton-line" />
                        {i % 3 === 0 && <span className="skeleton-line skeleton-line-short" />}
                      </span>
                    </div>
                  ))}
                </div>
              )}
              {historyLoading && visibleMessages.length > 0 && (
                <p className="msg-loading-older" role="status">အဟောင်းတွေ တင်နေတယ်…</p>
              )}
              {!historyLoading && visibleMessages.length === 0 && (
                <p className="list-status">{messages.length === 0
                  ? 'မက်ဆေ့ချ် မရှိသေးဘူး။ ပထမဆုံး မက်ဆေ့ချ် ပို့လိုက်ပါ။'
                  : 'ကိုက်ညီတဲ့ မက်ဆေ့ချ် မတွေ့ဘူး။ Tag/ရှာထားတာ ရှင်းပြီး ပြန်ကြည့်ပါ။'}</p>
              )}
              {visibleMessages.map((um, idx) => {
                const msg = um.msg
                const prevUm = visibleMessages[idx - 1]
                const dateSep = !prevUm || !isSameDay(prevUm.date, um.date)
                  ? dateSeparatorLabel(um.date) : null
                const sepRow = dateSep
                  ? <div className="date-sep" role="separator" aria-label={dateSep} data-label={dateSep}><span>{dateSep}</span></div>
                  : null
                const unreadRow = idx === unreadIdx && unreadMark
                  ? (
                    <div className="unread-sep" role="separator"
                      aria-label={`မဖတ်ရသေးတဲ့ စာ ${unreadMark.count} စောင်`}>
                      <span>မဖတ်ရသေးတဲ့ စာ {unreadMark.count} စောင်</span>
                    </div>
                  )
                  : null
                if (msg?.isService) {
                  return (
                    <Fragment key={um.key}>
                      {sepRow}
                      {unreadRow}
                      <div className="service-row"><span>{serviceText(msg)}</span></div>
                    </Fragment>
                  )
                }
                const outgoing = isSaved || (msg ? msg.isOutgoing : true)
                const grouped = !dateSep && !unreadRow && groupedWithPrev(prevUm, um)
                const nextUm = visibleMessages[idx + 1]
                const groupLast = !(idx + 1 !== unreadIdx && nextUm && groupedWithPrev(um, nextUm))
                const read = isSaved ? true : msg ? (readOutMap[selected.id] ?? 0) >= msg.id : false
                const reactions = msg?.reactions?.reactions ?? []
                const isRound = um.mediaKind === 'videonote' || (msg?.media?.type === 'video' && msg.media.isRound)
                const isSticker = msg?.media?.type === 'sticker' && !msg.text
                const hasText = Boolean(msg?.text || um.text)
                /* Group incoming: sender avatar column, shown on the
                   last bubble of a same-sender group (Telegram style),
                   spacer otherwise so bubbles stay aligned. Broadcast
                   channels/gigagroups post as the channel itself, so no
                   avatar column or repeated sender name there. */
                const isBroadcast = selected.type === 'chat'
                  && (selected.chatType === 'channel' || selected.chatType === 'gigagroup')
                const showAvatarCol = !outgoing && selected.type === 'chat' && !isBroadcast && !!msg
                /* Sticker meta pill floats over the sticker; with a
                   reactions row or forward label below/above it would
                   overlap, so it goes static under the sticker. */
                const stickerMetaStatic = isSticker && (reactions.length > 0 || !!msg?.forward)
                const metaEl = (inline: boolean) => (
                  <span className={`msg-meta${inline ? ' msg-meta-inline' : ''}`}>
                    {(um.effectEmoji || msg?.effectId) && (
                      <span className="msg-effect" title="Effect ပါတယ်" aria-label="Effect ပါတယ်">
                        {um.effectEmoji ?? <IconSparkle />}
                      </span>
                    )}
                    {msg?.signature && <span className="msg-signature">{msg.signature}</span>}
                    {msg?.isSilent && (
                      <span className="msg-views" role="img" aria-label="အသံမမြည်ဘဲ ပို့ထားတယ်" title="အသံမမြည်ဘဲ ပို့ထားတယ်"><IconMute /></span>
                    )}
                    {compactCount(msg?.views) && (
                      <span className="msg-views" aria-label={`ကြည့်ရှုသူ ${msg!.views!.toLocaleString()} ယောက်`}>
                        <IconEye />{compactCount(msg?.views)}
                      </span>
                    )}
                    {compactCount(msg?.forwards) && msg!.forwards! > 0 && (
                      <span className="msg-views" aria-label={`ပြန်မျှဝေထားတာ ${msg!.forwards!.toLocaleString()} ကြိမ်`}>
                        <IconForward size={14} />{compactCount(msg?.forwards)}
                      </span>
                    )}
                    {msg?.editDate && !msg.hideEditMark ? <span>ပြင်ထားတယ်</span> : null}
                    <time dateTime={um.date.toISOString()}
                      title={formatDateTimeLabel(um.date)}>
                      {formatMessageTime(um.date)}
                    </time>
                    {outgoing && um.status === 'sending' && um.progress !== undefined && um.progress < 100 && <span>{um.progress}%</span>}
                    {outgoing && (um.status === 'sending' || um.queued
                      ? <span className="tick" role="img" aria-label={um.queued ? 'ပို့ဖို့ စောင့်နေတယ်' : 'ပို့နေတယ်'}><IconClock /></span>
                      : um.status === 'failed' ? null
                      : <span className={`tick ${read ? 'read' : ''}`} role="img"
                          aria-label={read ? 'ဖတ်ပြီးပြီ' : 'ပို့ပြီးပြီ'}><IconCheck double={read} /></span>)}
                  </span>
                )
                return (
                  <Fragment key={um.key}>
                  {sepRow}
                  {unreadRow}
                  <SwipeReply data-msg-id={msg?.id} enabled={!!msg}
                    onReply={() => { if (msg) startReply(msg) }}
                    className={`msg-row ${outgoing ? 'out' : 'in'} ${grouped ? 'grouped' : ''} ${groupLast ? 'group-last' : ''} ${showAvatarCol ? 'has-avatar' : ''} ${!msg ? 'msg-new' : ''} ${msg && highlightMsgId === msg.id ? 'msg-highlight' : ''}`}>
                    {/* No aria-hidden on the avatar column: it hid the
                        focusable profile button from assistive tech. */}
                    {showAvatarCol && msg && (
                      <span className="msg-avatar-col">
                        {groupLast && (
                          <button type="button" className="msg-avatar-btn" aria-label={`${msg.sender.displayName} profile ကြည့်မယ်`}
                            onClick={() => setSenderProfile(msg.sender)}>
                            <Avatar client={client} peer={msg.sender} size={32} />
                          </button>
                        )}
                      </span>
                    )}
                    <div className={`msg-bubble ${isRound ? 'round-bubble' : ''} ${isSticker ? 'sticker-bubble' : ''} ${stickerMetaStatic ? 'sticker-meta-static' : ''}`}
                      {...(msg ? longPressProps({ msg }) : {})}>
                      {!outgoing && !grouped && selected.type === 'chat' && !isBroadcast && msg && (
                        <div className="msg-sender"><button type="button" className="msg-sender-btn"
                          onClick={() => setSenderProfile(msg.sender)}>{msg.sender.displayName}</button>
                          {msg.fromRank && <span className="msg-sender-rank"> · {msg.fromRank}</span>}
                        </div>
                      )}
                      {msg?.forward && <div className="msg-forward">ပြန်မျှဝေထားတယ် · {msg.forward.sender.displayName}</div>}
                      {msg?.viaBot && viaBotLabel(msg.viaBot.username, msg.viaBot.displayName) && (
                        <div className="msg-via">
                          {msg.viaBot.username
                            ? <button type="button" onClick={() => void openMention(msg.viaBot!.username!)}>
                                {viaBotLabel(msg.viaBot.username, msg.viaBot.displayName)}
                              </button>
                            : viaBotLabel(msg.viaBot.username, msg.viaBot.displayName)}
                          {' '}မှတစ်ဆင့် ပို့ထားတယ်
                        </div>
                      )}
                      {msg?.replyToMessage && (
                        <ReplyQuote msg={msg}
                          original={msg.replyToMessage.id !== null && msg.replyToMessage.origin === 'same_chat'
                            ? (loadedById.get(msg.replyToMessage.id) ?? replyCache[`${selected.id}:${msg.replyToMessage.id}`])
                            : undefined}
                          fallbackName={isSaved ? 'သိမ်းထားတဲ့စာ' : selected.type === 'user' ? selected.displayName : undefined}
                          onJump={jumpToMessage} />
                      )}
                      {!msg && um.replyText && <TempQuote name={um.replyName} text={um.replyText} />}
                      {client && msg?.media?.type === 'poll' && (
                        <PollView client={client} msg={msg} onError={setError} onUpdate={(m) => setMessages((prev) => prev.map((x) => (x.msg && sameMessage({ id: x.msg.id, chatId: x.msg.chat.id }, { id: m.id, chatId: m.chat.id }) ? toUi(m) : x)))} />
                      )}
                      {client && msg && msg.media?.type !== 'poll'
                        && (msg.media?.type !== 'webpage' || msg.invertMedia) && (
                        <MediaView key={mediaIdentity(msg.media)} client={client} msg={msg} accountId={me?.id ?? null} onPhoto={setPhotoViewer} onTgLink={(u) => void openTgLink(u)} onBotCommand={(cmd) => { if (selected) void client.sendText(selected, cmd).catch(() => {}) }} />
                      )}
                      {!msg && um.mediaUrl && um.mediaKind === 'photo' && <img className="msg-photo" src={um.mediaUrl} alt="" />}
                      {!msg && um.mediaUrl && um.mediaKind === 'video' && <video className="msg-video" src={um.mediaUrl} controls playsInline />}
                      {!msg && um.mediaKind === 'videonote' && (
                        <RoundVideoPlayer url={um.mediaUrl ?? null} duration={um.duration ?? 0}
                          progress={um.status === 'sending' ? um.progress : undefined} />
                      )}
                      {!msg && um.mediaKind === 'voice' && (
                        <VoicePlayer
                          bars={um.waveform
                            ? Array.from({ length: 36 }, (_, i) => um.waveform![Math.floor((i / 36) * um.waveform!.length)] ?? 4)
                            : []}
                          duration={um.duration ?? 0}
                          url={um.mediaUrl ?? null}
                          loading={!um.mediaUrl} />
                      )}
                      {!msg && um.mediaName && !um.mediaUrl && <div className="media-label">ဖိုင်: {um.mediaName}</div>}
                      {!msg && (um.mediaSpoiler || um.mediaTtl) && (
                        <div className="media-flags">
                          {um.mediaSpoiler && <span>ဖုံးကွယ်ထားတယ်</span>}
                          {um.mediaTtl === VIEW_ONCE_TTL && <span>တစ်ခါကြည့်ပဲ</span>}
                          {um.mediaTtl && um.mediaTtl !== VIEW_ONCE_TTL && <span>{um.mediaTtl} စက္ကန့်အကြာ ပျောက်မယ်</span>}
                        </div>
                      )}
                      {hasText && (
                        <div className="msg-text">
                          {msg ? <RichText msg={msg} client={client} onHashtag={openHashtag} onMention={(u) => void openMention(u)} onTgLink={(u) => void openTgLink(u)} /> : um.text}
                          {/* Meta floats at the end of the last text line
                              (Telegram style) instead of its own row. */}
                          {metaEl(true)}
                        </div>
                      )}
                      {client && msg && msg.media?.type === 'webpage' && !msg.invertMedia && (
                        <MediaView key={mediaIdentity(msg.media)} client={client} msg={msg} accountId={me?.id ?? null} onPhoto={setPhotoViewer} onTgLink={(u) => void openTgLink(u)} />
                      )}
                      {msg && isSaved && <SavedTagChips msgId={msg.id} version={tagVer} />}
                      {msg && (
                        <TranslationBlock translating={translatingKey === um.key}
                          translation={translations[um.key]}
                          onToggleOriginal={(show) => setTranslations((prev) => ({ ...prev, [um.key]: { ...prev[um.key], showOriginal: show } }))}
                          onCopy={(t) => {
                            if (!navigator.clipboard?.writeText) { setError('ကူးလို့မရဘူး။'); return }
                            void navigator.clipboard.writeText(t)
                              .then(() => setNotice('ဘာသာပြန်စာ ကူးထားပြီ။'))
                              .catch(() => setError('ကူးလို့မရဘူး။'))
                          }} />
                      )}
                      {reactions.length > 0 && (
                        <div className="reactions">
                          {reactions.map((r) => {
                            const mine = r.order !== null
                            /* Custom emoji = document id, not displayable text:
                               show a line icon instead of the raw id number. */
                            const label = typeof r.emoji === 'string' ? r.emoji : null
                            const count = compactCount(r.count) ?? String(r.count)
                            const inner = <>{label === null ? <IconSmile /> : isHeartEmoji(label) ? <IconHeart /> : label} <span className="reaction-count">{count}</span></>
                            /* Paid (Stars) chip is display-only: tapping it
                               used to send a plain ⭐ reaction. */
                            if (!canToggleReaction(r.isPaid)) {
                              return (
                                <span key={reactionChipKey(r.emoji, r.isPaid)}
                                  className={`reaction-chip reaction-chip-paid ${mine ? 'mine' : ''}`}
                                  role="img"
                                  aria-label={`Stars နဲ့ ပေးထားတဲ့ reaction ${r.count} ခု${mine ? '၊ ကိုယ်လည်း ပေးထားတယ်' : ''}`}>
                                  {inner}
                                </span>
                              )
                            }
                            return (
                              <button key={reactionChipKey(r.emoji, r.isPaid)} type="button"
                                className={`reaction-chip ${mine ? 'mine' : ''}`}
                                aria-pressed={mine}
                                aria-label={`${label ?? 'အထူး emoji'} reaction ${r.count} ခု${mine ? '၊ ကိုယ်လည်း ပေးထားတယ်' : ''}`}
                                onClick={() => msg && void react(msg, r.emoji)}>
                                {inner}
                              </button>
                            )
                          })}
                        </div>
                      )}
                      {msg && isBroadcast && (
                        <CommentBar msg={msg} onOpen={setCommentMsg} />
                      )}
                      {client && msg && (
                        <InlineKeyboard client={client} peer={selected} msg={msg}
                          onNotice={setNotice} onError={setError} onOpenUrl={openUrlConfirm}
                          onSwitchInline={(u, q) => { onDraftChange(`@${u} ${q}`); composerRef.current?.focus() }} />
                      )}
                      {!hasText && metaEl(false)}
                      {um.status === 'failed' && (
                        <div className="msg-failed">
                          <span className="msg-failed-reason">{um.error ?? 'ပို့လို့မရဘူး'}</span>
                          <span className="msg-failed-actions">
                            <button type="button" onClick={() => retryTemp(um)}>{um.queued ? 'အခုထပ်ပို့မယ်' : 'ထပ်ပို့မယ်'}</button>
                            <button type="button" onClick={() => setMessages((prev) => prev.filter((x) => x.key !== um.key))}>ဖျက်မယ်</button>
                          </span>
                        </div>
                      )}
                    </div>
                  </SwipeReply>
                  </Fragment>
                )
              })}
            </div>
            </div>

            {awayFromBottom && !viewingOld && (
              <ScrollDownButton count={newBelow} onClick={() => {
                stickBottomRef.current = true
                setNewBelow(0); setAwayFromBottom(false)
                scrollToBottom(true)
              }} />
            )}
            {slowRemaining > 0 && (
              <div className="conn-pill slow-pill">{slowmodeLabel(slowRemaining)}</div>
            )}
            {(replyTo || editing) && (
              <div className="composer-context">
                <div className="composer-context-main">
                  <strong>{editing ? 'မက်ဆေ့ချ် ပြင်နေတယ်' : replyTo ? `${replyTo.sender.displayName} ကို ပြန်ဖြေမယ်` : 'ပြန်ဖြေမယ်'}</strong>
                  <span>{editing ? (editing.text || mediaLabel(editing)) : replyTo ? previewText(replyTo) : ''}</span>
                </div>
                <button type="button" className="clear-btn" aria-label="ပိတ်မယ်"
                  onClick={() => { setReplyTo(null); if (editing) setEditing(null) }}><IconClose /></button>
              </div>
            )}
            {emojiOpen && client && (
              <EmojiStickerGifPicker
                client={client} peer={selected}
                onEmoji={insertEmoji}
                onSendSticker={(raw) => void sendStickerNow(raw)}
                onSendGif={(item) => void sendGifNow(item)}
                onError={setError}
              />
            )}
            {/* Recording ticks/cancel go to the peer captured at record
                start, not `selected`: switching chats mid-record used
                to show 'recording…' in the wrong chat, and cancelling
                left the indicator up until it expired. */}
            {videoRecording && client ? (
              <VideoNoteRecorder
                onSend={(result) => sendVideoNoteNow(result, undefined, recordCtxRef.current)}
                onSchedule={(result) => { pendingVideoRef.current = { result, ctx: recordCtxRef.current }; setVideoRecording(false); setSchedulePicker('videonote') }}
                onCancel={() => { const p = recordCtxRef.current?.peer; if (p && p.id !== me?.id) client.sendTyping(p, 'cancel').catch(() => {}); setVideoRecording(false) }}
                onError={setError}
                onNotice={setNotice}
                onRecordingTick={() => { const p = recordCtxRef.current?.peer ?? selected; if (p && p.id !== me?.id) client.sendTyping(p, 'record_round').catch(() => {}) }}
              />
            ) : recording && client ? (
              <VoiceRecorder
                onSend={(result) => sendVoiceNow(result, undefined, recordCtxRef.current)}
                onSchedule={(result) => { pendingVoiceRef.current = { result, ctx: recordCtxRef.current }; setRecording(false); setSchedulePicker('voice') }}
                onCancel={() => { const p = recordCtxRef.current?.peer; if (p && p.id !== me?.id) client.sendTyping(p, 'cancel').catch(() => {}); setRecording(false) }}
                onError={setError}
                onNotice={setNotice}
                onRecordingTick={() => { const p = recordCtxRef.current?.peer ?? selected; if (p && p.id !== me?.id) client.sendTyping(p, 'record_voice').catch(() => {}) }}
              />
            ) : !writeState(selected).canWrite ? (
              <NoWriteBar canJoin={writeState(selected).canJoin} joinBusy={joinBusy}
                reason={writeState(selected).reason}
                muted={!!findDialog(selected.id)?.muted}
                hasLinkedChat={chatFull?.peerId === selected.id && !!chatFull.linkedChat}
                onJoin={() => void joinSelected()}
                onToggleMute={() => void toggleMuteSelected()}
                onComments={() => { if (chatFull?.linkedChat) void openChat(chatFull.linkedChat) }} />
            ) : (
            <>
            {liveLoc && selected && liveLoc.peerId === selected.id && (
              <div className="live-loc-bar" role="status">
                <span className="live-loc-dot" />
                <span>တိုက်ရိုက်တည်နေရာ မျှဝေနေတယ် · {formatClock(new Date(liveLoc.until))} အထိ</span>
                <button type="button" onClick={() => stopLiveLocation('တိုက်ရိုက်တည်နေရာ မျှဝေတာ ရပ်လိုက်ပြီ။')}>ရပ်မယ်</button>
              </div>
            )}
            {showCommands && (
              <BotCommandPanel commands={botInfo.commands} filter={botCommandFilter(draft)}
                onClose={() => setBotCmdOpen(false)}
                onPick={(c) => sendTextNow(`/${c}`)} />
            )}
            {client && inlineMatch && (
              <InlineBotPanel client={client} peer={selected} username={inlineMatch[1]} query={inlineMatch[2]}
                onSend={(item) => {
                  const peerId = selected.id; const queryDraft = draft
                  setDraft('')
                  void sendGifNow(item).then((ok) => {
                    if (!ok && shouldRestoreInlineDraft({
                      sameChat: selectedIdRef.current === peerId,
                      currentDraft: draftsRef.current[peerId] ?? '',
                    })) setDrafts((prev) => ({ ...prev, [peerId]: queryDraft }))
                  })
                }}
                onStartBot={(u, param) => {
                  void (async () => {
                    try {
                      const botPeer = await client.getPeer(u)
                      setDraft('')
                      await openChat(botPeer)
                      setDrafts((prev) => ({ ...prev, [botPeer.id]: param ? `/start ${param}` : '/start' }))
                    } catch { setError('Bot ကို ဖွင့်လို့မရဘူး။') }
                  })()
                }}
                onError={setError} />
            )}
            {replyKb && (
              <ReplyKeyboard rows={replyKb.rows}
                onText={(t) => sendTextNow(t)}
                onRequestGeo={() => sendLocationNow(0)}
                onRequestPoll={() => setPollOpen(true)}
                onRequestPhone={() => { setNotice('ကိုယ့်ဖုန်းနံပါတ် မျှဝေချင်ရင် အချက်အလက် ဖြည့်ပြီး ပို့ပါ။'); setContactOpen(true) }}
                onOpenUrl={openUrlConfirm}
                onHide={() => setReplyKbHiddenFor(replyKb.key)} />
            )}
            {quickQuery !== undefined && (
              <QuickReplyPanel query={quickQuery}
                onPick={(t) => { onDraftChange(t); composerRef.current?.focus() }}
                onManage={() => setQuickOpen(true)} />
            )}
            {draft.trim() && !inlineMatch && !showCommands && quickQuery === undefined
              && (formatOpen || composerSel || pickedEffect || /(https?:\/\/|www\.)[^\s]+/i.test(draft)) && (
              <FormatBar draft={draft} noLinkPreview={noLinkPreview}
                onFormat={applyFormat} onToggleLinkPreview={() => setNoLinkPreview((v) => !v)}
                effectEmoji={pickedEffect?.emoji ?? null}
                onOpenEffects={() => setEffectOpen(true)} />
            )}
            <div className="composer">
              <input ref={fileInputRef} type="file" hidden
                onChange={(e) => {
                  const f = e.target.files?.[0]
                  if (f) { setPendingFile(f); setPendingCaption(draft); setPendingSpoiler(false); setPendingTtl(null) }
                  e.target.value = ''
                }} />
              {!editing && (botInfo.commands.length > 0 || botInfo.menuUrl) && (
                <button type="button" className="bot-menu-btn" title="Bot menu" aria-label="Bot menu"
                  onClick={() => { if (botInfo.menuUrl) openUrlConfirm(botInfo.menuUrl); else setBotCmdOpen((v) => !v) }}>
                  {botInfo.menuText ?? '/'}
                </button>
              )}
              {/* No attach while editing: the file sheet would take the
                  edit text as its caption and clear it on send. */}
              {!editing && (
                <button type="button" className="icon-btn composer-icon" title="ပူးတွဲပို့မယ်" aria-label="ပူးတွဲပို့မယ်" onClick={() => setAttachOpen(true)}><IconAttach /></button>
              )}
              <textarea ref={composerRef} value={draft} onChange={(e) => onDraftChange(e.target.value)}
                onKeyDown={(e) => {
                  // Never send mid-IME-composition (Burmese/CJK keyboards
                  // use Enter to confirm a candidate; some Android
                  // keyboards report it as keyCode 229 / key 'Process'
                  // without isComposing).
                  if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing
                    && e.nativeEvent.keyCode !== 229) {
                    e.preventDefault(); sendTextNow()
                  }
                }}
                placeholder={editing ? 'ပြင်နေတယ်…' : 'စာရေးပါ…'} rows={1}
                onSelect={(e) => setComposerSel(e.currentTarget.selectionStart !== e.currentTarget.selectionEnd)}
                enterKeyHint="send" autoCapitalize="sentences" aria-label="မက်ဆေ့ချ်" />
              {messageLength(draft) > MESSAGE_LIMIT - 296 && (
                <span className={`composer-count${messageLength(draft) > MESSAGE_LIMIT ? ' over' : ''}`}
                  title="ပို့နိုင်တဲ့ စာလုံး အရေအတွက်">{messageLength(draft)}/{MESSAGE_LIMIT}</span>
              )}
              {!editing && !draft.trim() && (
                <button type="button" className="icon-btn composer-icon" title="အမြန်ပြန်စာများ"
                  aria-label="အမြန်ပြန်စာများ" onClick={() => setQuickOpen(true)}><IconBolt /></button>
              )}
              <button type="button" className="icon-btn composer-icon" title="Emoji" aria-label="Emoji ရွေးမယ်"
                aria-pressed={emojiOpen} onClick={() => setEmojiOpen((v) => !v)}><IconSmile /></button>
              {draft.trim() && (
                <button type="button" className={`icon-btn composer-icon fmt-toggle${formatOpen ? ' active' : ''}`}
                  title="စာသား ပုံစံပြင်မယ်" aria-label="စာသား ပုံစံပြင်မယ်" aria-pressed={formatOpen}
                  onMouseDown={(e) => e.preventDefault()}
                  onClick={() => setFormatOpen((v) => !v)}>Aa</button>
              )}
              <SendMicButtons hasDraft={!!draft.trim()} editing={!!editing}
                onSend={() => sendTextNow()}
                onSchedule={() => setSchedulePicker('text')}
                onVideoNote={() => { setEmojiOpen(false); if (selected) recordCtxRef.current = { peer: selected, reply: replyTo, accountId: me?.id ?? null }; setVideoRecording(true) }}
                onVoice={() => { setEmojiOpen(false); if (selected) recordCtxRef.current = { peer: selected, reply: replyTo, accountId: me?.id ?? null }; setRecording(true) }} />
            </div>
            </>
            )}
          </>
        )}
      </main>

      {effectOpen && client && (
        <EffectSheet client={client} isPremium={!!me?.isPremium} picked={pickedEffect}
          onPick={setPickedEffect} onClose={() => setEffectOpen(false)} />
      )}
      {attachOpen && selected && (
        <AttachSheet
          canPoll={selected.type !== 'user'}
          onClose={() => setAttachOpen(false)}
          onFile={() => { setAttachOpen(false); fileInputRef.current?.click() }}
          onPoll={() => { setAttachOpen(false); setPollOpen(true) }}
          onLocation={sendLocationNow}
          onContact={() => { setAttachOpen(false); setContactOpen(true) }}
        />
      )}
      {pollOpen && (
        <PollCreateSheet
          onClose={() => setPollOpen(false)}
          onSend={(draft) => {
            setPollOpen(false)
            sendSpecialNow({ kind: 'poll', draft }, `${draft.quiz ? 'မေးခွန်း' : 'စစ်တမ်း'}: ${draft.question}`)
          }}
        />
      )}
      {contactOpen && (
        <ContactShareSheet
          onClose={() => setContactOpen(false)}
          onSend={(draft) => {
            setContactOpen(false)
            sendSpecialNow({ kind: 'contact', draft }, `အဆက်အသွယ်: ${draft.firstName}`)
          }}
        />
      )}

      {menu && (
        <ContextMenu x={menu.x} y={menu.y} msg={menu.msg}
          dialog={menu.dialog ? (findDialog(menu.dialog.peerId) ?? menu.dialog) : undefined}
          ownId={me?.id} onClose={() => setMenu(null)}
          canPin={!!menu.msg && !!selected && menu.msg.chat.id === selected.id && canPinInChat(selected as never)}
          onReact={(m, e) => void react(m, e)}
          onReply={(m) => startReply(m)}
          onCopy={(ok) => { setMenu(null); if (ok) setNotice('ကူးထားပြီ။'); else setError('ကူးလို့ မရဘူး။ စာသားကို ကိုယ်တိုင် ရွေးပြီး ကူးကြည့်ပါ။') }}
          onTranslate={(m) => { setTranslateMsg(m); setMenu(null) }}
          onEdit={(m) => startEdit(m)}
          onForward={(m) => { setForwardMsg(m); setMenu(null) }}
          onPin={(m) => void pinMsg(m)}
          onDelete={deleteMsg}
          onTag={isSaved ? (m) => { setTagMsg(m); setMenu(null) } : undefined}
          onDialogAction={(a) => { if (menu.dialog) void dialogAction(findDialog(menu.dialog.peerId) ?? menu.dialog, a) }} />
      )}

      {quickOpen && (
        <QuickReplySheet
          onClose={() => setQuickOpen(false)}
          onInsert={(t) => {
            onDraftChange(draft.trim() ? `${draft.replace(/\s+$/, '')} ${t}` : t)
            setQuickOpen(false); composerRef.current?.focus()
          }}
          onSend={(t) => { setQuickOpen(false); sendTextNow(t) }} />
      )}
      {tagMsg && (
        <TagSheet msgId={tagMsg.id} preview={previewText(tagMsg)}
          onClose={() => setTagMsg(null)}
          onChanged={() => setTagVer((v) => v + 1)} />
      )}
      {translateMsg && (
        <TranslateSheet current={translateLang}
          onClose={() => setTranslateMsg(null)}
          onPick={(code) => { const m = translateMsg; setTranslateMsg(null); void translateNow(m, code) }} />
      )}

      {forwardMsg && (
        <ForwardPicker client={client} dialogs={forwardTargets(dialogs, archivedDialogs)}
          onClose={() => setForwardMsg(null)} onPick={(peer) => void forwardTo(peer)} />
      )}

      {pendingFile && (
        <MediaPreviewSheet file={pendingFile} caption={pendingCaption}
          spoiler={pendingSpoiler} ttl={pendingTtl}
          allowTtl={mediaTtlAllowed(selected
            ? { type: selected.type, isBot: selected.type === 'user' ? selected.isBot : false, isSelf: isSaved }
            : null)}
          onCaption={setPendingCaption} onSpoiler={setPendingSpoiler} onTtl={setPendingTtl}
          onClose={closePendingFile}
          onSend={() => {
            sendFileNow(pendingFile, pendingCaption.trim(), undefined,
              { spoiler: pendingSpoiler, ttl: mediaTtlAllowed(selected
                ? { type: selected.type, isBot: selected.type === 'user' ? selected.isBot : false, isSelf: isSaved }
                : null) ? pendingTtl : null })
            setPendingFile(null); setPendingCaption(''); setDraft('')
            setPendingSpoiler(false); setPendingTtl(null)
          }}
          scheduleOpen={schedulePicker === 'file'}
          onSchedule={() => setSchedulePicker('file')} />
      )}

      {photoViewer && <PhotoViewer url={photoViewer} onClose={() => setPhotoViewer(null)} />}

      {tgLinkSheet && (
        <div className="sheet-backdrop" onClick={closeTgLinkSheet}>
          <div className="sheet confirm-sheet" role="dialog" aria-modal="true"
            aria-label="လင့်ခ်" onClick={(e) => e.stopPropagation()}>
            <div className="sheet-head"><strong>{tgLinkSheet.title ?? 'လင့်ခ်'}</strong>
              <button type="button" className="icon-btn" aria-label="ပိတ်မယ်" disabled={tgLinkSheet.busy}
                onClick={closeTgLinkSheet}><IconClose /></button></div>
            {tgLinkSheet.meta && <p className="sheet-note">{tgLinkSheet.meta}</p>}
            <p className="sheet-note">{xMeDisplay(tgLinkSheet.url)}</p>
            {tgLinkSheet.busy && !tgLinkSheet.title && <p className="sheet-note">စစ်နေတယ်…</p>}
            {tgLinkSheet.error && <p className="sheet-note">{tgLinkSheet.error}</p>}
            {tgLinkSheet.parsed.kind === 'unknown' && !tgLinkSheet.error && (
              <p className="sheet-note">ဒီလင့်ခ်ကို X Chat ထဲမှာ ဖွင့်လို့မရဘူး။</p>)}
            {tgLinkSheet.parsed.kind === 'invite' && tgLinkSheet.title && (
              <button type="button" className="btn-primary" disabled={tgLinkSheet.busy}
                onClick={() => void joinFromTgLink()}>
                {tgLinkSheet.busy ? 'ဝင်နေတယ်…' : 'ဝင်မယ်'}</button>)}
            <button type="button" className="btn-secondary"
              onClick={() => {
                const text = xMeCopy(tgLinkSheet.url)
                if (!navigator.clipboard) { setError('လင့်ခ် ကူးလို့မရဘူး။ စာသားကို ဖိပြီး ကူးပါ။'); return }
                void navigator.clipboard.writeText(text)
                  .then(() => setNotice('လင့်ခ် ကူးထားပြီ။'))
                  .catch(() => setError('လင့်ခ် ကူးလို့မရဘူး။ စာသားကို ဖိပြီး ကူးပါ။'))
              }}>လင့်ခ် ကူးမယ်</button>
          </div>
        </div>
      )}

      {confirm && (
        <ConfirmSheet text={confirm.text}
          onYes={() => { confirm.action(); setConfirm(null) }}
          onNo={() => setConfirm(null)} />
      )}

      {schedulePicker && selected && (<Suspense fallback={<SheetLoading />}>
        <SchedulePickerSheet
          allowOnline={selected.type === 'user' && !selected.isBot && selected.id !== me?.id}
          onClose={() => { setSchedulePicker(null); pendingVoiceRef.current = null; pendingVideoRef.current = null }}
          onPick={(choice) => {
            const kind = schedulePicker
            setSchedulePicker(null)
            if (kind === 'text') scheduleTextNow(choice)
            else if (kind === 'file' && pendingFile) {
              if (pendingTtl !== null) setNotice('အချိန်သတ်မှတ် ပို့တာမှာ တစ်ခါကြည့်/ပျောက်ချိန် မပါဘူး။')
              sendFileNow(pendingFile, pendingCaption.trim(), choice, { spoiler: pendingSpoiler })
              setPendingFile(null); setPendingCaption(''); setDraft('')
              setPendingSpoiler(false); setPendingTtl(null)
            } else if (kind === 'voice' && pendingVoiceRef.current) {
              sendVoiceNow(pendingVoiceRef.current.result, choice, pendingVoiceRef.current.ctx)
              pendingVoiceRef.current = null
            } else if (kind === 'videonote' && pendingVideoRef.current) {
              sendVideoNoteNow(pendingVideoRef.current.result, choice, pendingVideoRef.current.ctx)
              pendingVideoRef.current = null
            }
          }}
        />
      </Suspense>)}
      {scheduledOpen && client && selected && (<Suspense fallback={<SheetLoading />}>
        <ScheduledListSheet key={selected.id}
          client={client} peer={selected}
          onClose={() => setScheduledOpen(false)}
          setError={setError} setNotice={setNotice}
          onCountChange={(peerId, count) => setScheduledCounts((prev) => ({ ...prev, [peerId]: count }))}
          onSentNow={() => { if (client) void loadDialogs(client) }}
        />
      </Suspense>)}

      {sheet === 'settings' && client && me && (<Suspense fallback={<SheetLoading />}>
        <SettingsSheet client={client} me={me} themePref={themePref} setThemePref={setThemePref}
          appearance={appearance} setAppearance={setAppearance}
          autoFullscreen={autoFullscreen}
          setAutoFullscreen={(v) => { setAutoFullscreen(v); if (v) { autoFsAttemptedRef.current = true; void requestFullscreen() } }}
          isFullscreen={isFullscreen} canFullscreen={canFullscreen() && !isStandalone()}
          toggleFullscreen={() => void toggleFullscreen()}
          canInstall={!!installEvent && !isStandalone()} onInstall={() => void installApp()}
          showIosInstallHint={isIosSafari() && !isStandalone()}
          initialPage={settingsStart} resetSignal={navReset}
          onTranslateLangChange={setTranslateLang}
          onClose={closeSheet} onLogout={() => { setReturnSheet(null); void logout() }}
          onMeUpdated={(u) => setMe(u)} setError={setError} setNotice={setNotice}
          onLockNow={() => { setSheet(null); setReturnSheet(null); setLocked(true) }}
          onClearLocalData={() => {
            setDrafts({})
            setCachedRows([])
            try {
              clearableLocalKeys(Object.keys(localStorage))
                .forEach((k) => localStorage.removeItem(k))
            } catch { /* ignore */ }
          }}
          onOpenFolders={openFolderManager}
          onOpenSaved={() => { setSheet(null); setReturnSheet(null); if (me) void openChat(me) }}
          onNewChat={(fromPage) => { setSettingsStart(fromPage); setReturnSheet('settings'); setNewChatMode('all'); setSheet('newchat') }}
          onContacts={(fromPage) => { setSettingsStart(fromPage); setReturnSheet('settings'); setNewChatMode('contacts'); setSheet('newchat') }} />
      </Suspense>)}
      {sheet === 'newchat' && client && (<Suspense fallback={<SheetLoading />}>
        <NewChatSheet client={client} me={me} mode={newChatMode} onClose={closeSheet} resetSignal={navReset}
          onOpen={(peer) => { setSheet(null); setReturnSheet(null); void openChat(peer) }}
          setError={setError} setNotice={setNotice}
          onCreated={() => void loadDialogs(client)} />
      </Suspense>)}
      {sheet === 'peerinfo' && client && selected && (<Suspense fallback={<SheetLoading />}>
        <PeerInfoSheet key={selected.id} client={client} peer={selected} accountId={me?.id ?? null} onClose={() => setSheet(null)}
          muted={findDialog(selected.id)?.muted ?? false}
          onMuteChange={(m) => applyMuteEverywhere(selected.id, m)}
          setError={setError} setNotice={setNotice}
          onJump={(m) => { setSheet(null); jumpToMessage(m) }}
          onMessage={(p) => { setSheet(null); void openChat(p) }}
          onCall={(p, video) => { setSheet(null); void startCall(p, video) }}
          onOpenPeer={(p) => { setSheet(null); void openChat(p) }}
          isSelf={!!me && selected.id === me.id} />
      </Suspense>)}
      {senderProfile && client && (<Suspense fallback={<SheetLoading />}>
        <PeerInfoSheet key={`sender-${senderProfile.id}`} client={client} peer={senderProfile}
          accountId={me?.id ?? null} onClose={() => setSenderProfile(null)}
          setError={setError} setNotice={setNotice}
          onMessage={(p) => { setSenderProfile(null); void openChat(p) }}
          onCall={(p, video) => { setSenderProfile(null); void startCall(p, video) }}
          onOpenPeer={(p) => { setSenderProfile(null); void openChat(p) }}
          isSelf={!!me && senderProfile.id === me.id} />
      </Suspense>)}
      {sheet === 'profile' && client && me && (
        <ProfileSheet client={client} me={me} onClose={() => setSheet(null)} resetSignal={navReset}
          onEdit={() => { setSettingsStart('account'); setReturnSheet('profile'); setSheet('settings') }}
          onSettings={() => { setSettingsStart('home'); setReturnSheet('profile'); setSheet('settings') }}
          onSaved={() => { setSheet(null); setReturnSheet(null); void openChat(me) }}
          onContacts={() => { setReturnSheet('profile'); setNewChatMode('contacts'); setSheet('newchat') }}
          setError={setError} setNotice={setNotice} />
      )}
      {sheet === 'news' && !locked && client && me && (<Suspense fallback={<SheetLoading />}>
        <NewsFeed key={me.id} client={client} accountId={me.id}
          dialogs={dialogs} archivedDialogs={archivedDialogs}
          resetSignal={navReset}
          onClose={() => { setSheet(null); setReturnSheet(null) }}
          onOpenMessage={(msg) => { setSheet(null); setReturnSheet(null); jumpToMessage(msg) }}
          onTgLink={(u) => { setSheet(null); setReturnSheet(null); void openTgLink(u) }}
          onOpenProfile={(p) => { setSheet(null); setReturnSheet(null); setSenderProfile(p) }} />
      </Suspense>)}
      {commentMsg && client && !locked && (
        <CommentsSheet client={client} msg={commentMsg}
          onOpenProfile={(p) => { setCommentMsg(null); setSenderProfile(p) }}
          onClose={() => setCommentMsg(null)}
          setError={setError} setNotice={setNotice} />
      )}
      {sheet === 'phoosar' && !locked && client && me && (<Suspense fallback={<SheetLoading />}>
        <PhoosarTab key={me.id} client={client} me={me} onBadge={setPhoosarBadge}
          onOpenUsername={(username) => { setSheet(null); void openMention(username) }}
          onOpenPeerId={(id) => {
            setSheet(null)
            client.getPeer(id as never).then((peer) => void openChat(peer))
              .catch(() => setError('အဲဒီလူကို ဖွင့်လို့ မရပါ။'))
          }} />
      </Suspense>)}
      {folderManagerOpen && client && (
        // Rendered after the sheets so it stacks above Settings when opened
        // from there; closing it reveals Settings again (same page/scroll),
        // instead of landing back on the chat list.
        <FolderManagerSheet key={me?.id ?? 'none'} client={client} folders={customFolders}
          dialogs={archivedDialogs ? [...dialogs, ...archivedDialogs.filter((a) => !dialogs.some((d) => d.peerId === a.peerId))] : dialogs}
          onChanged={refreshFolders} onNotice={setNotice}
          onClose={() => setFolderManagerOpen(false)} />
      )}
      <BottomNav
          active={sheet === 'peerinfo' ? lastNavTabRef.current : sheetTab}
          hidden={locked || searchMode || folderManagerOpen || sheet === 'peerinfo' || !!senderProfile}
          unread={badgeTotal(dialogs)}
          phoosarBadge={phoosarBadge}
          showFabs={shouldShowFabs({
            sheetOpen: !!sheet && sheet !== 'news', scrollHidden: fabsHidden, locked, searchMode,
            folderManagerOpen, senderProfileOpen: !!senderProfile,
          }) && !composeMenuOpen}
          showCamera={storiesReady && !!client && !!me && !sheet}
          onTab={(t) => {
            if (!canOpenNavTab(t, !!me)) {
              setNotice('အကောင့် ချိတ်ဆက်နေတုန်းပဲ၊ ခဏစောင့်ပါ။')
              return
            }
            const active = sheetTab
            const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches
            if (t === active) {
              // Re-tap = back to the tab root (was a no-op everywhere
              // except Chats closing the open chat).
              setReturnSheet(null); setFabsHidden(false)
              if (t === 'chats') {
                if (isMobileNavWidth(window.innerWidth) && selected) setSelected(null)
                else dialogListRef.current?.scrollTo({ top: 0, behavior: reduced ? 'auto' : 'smooth' })
              } else if (t === 'phoosar') {
                // Scroll only — phoosar state (queue/chat) must survive.
                document.querySelector('.phoo-page')
                  ?.scrollTo({ top: 0, behavior: reduced ? 'auto' : 'smooth' })
              } else if (t === 'news') {
                document.querySelector('.news-sheet')
                  ?.scrollTo({ top: 0, behavior: reduced ? 'auto' : 'smooth' })
              } else setNavReset((n) => n + 1)
              return
            }
            setReturnSheet(null); setFabsHidden(false)
            if (t === 'settings') setSettingsStart('home')
            if (t === 'chats') { setSheet(null); if (isMobileNavWidth(window.innerWidth)) setSelected(null) }
            else setSheet(t)
          }}
          onCompose={() => {
            if (!me) { setNotice('အကောင့် ချိတ်ဆက်နေတုန်းပဲ၊ ခဏစောင့်ပါ။'); return }
            setComposeMenuOpen(true)
          }}
        onCamera={() => window.dispatchEvent(new Event('xchat-post-story'))} />
      {composeMenuOpen && !locked && me && (
        <ComposeMenu
          onClose={() => setComposeMenuOpen(false)}
          onPick={(action) => {
            setComposeMenuOpen(false)
            setNewChatMode(action)
            setReturnSheet(sheet === 'news' ? 'news' : null)
            setSheet('newchat')
          }} />
      )}
      {/* Always mounted while a call exists: unmounting on passcode
          lock killed remote audio (mic stayed live). Locked, it is
          invisible/inert under the opaque lock screen (z 200 > 90),
          so no caller identity shows; unlock reveals it. */}
      <CallOverlay client={client} state={callState} hidden={locked}
        onAccept={() => void acceptCall()} onEnd={() => void endCall()}
        onMute={toggleMute} onCamera={() => void toggleCamera()}
        onFlip={() => void flipCamera()} onSpeaker={toggleSpeaker} />
      {locked && hasPasscode() && <PasscodeLock onUnlock={() => setLocked(false)} />}
    </div>
  )
}

