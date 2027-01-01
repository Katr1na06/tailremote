import { t } from './i18n.js';
import { canSwapCtrlCmd } from './input.js';
import {
  createCopyDiagnosticsButton,
  el,
  renderDiagnosticsDetails,
  renderSendCadButton,
  renderStatsHudField,
  renderStreamModeField,
  renderSwapCtrlCmdField,
} from './panel-stream.js';

const $ = (id) => document.getElementById(id);

const CATEGORIES = [
  { id: 'display', labelKey: 'cc.tab.display' },
  { id: 'quality', labelKey: 'cc.tab.quality' },
  { id: 'sound', labelKey: 'cc.tab.sound' },
  { id: 'input', labelKey: 'cc.tab.input' },
  { id: 'security', labelKey: 'cc.tab.security' },
  { id: 'tools', labelKey: 'cc.tab.tools' },
];

function disabledCapabilityRow(label, reason = t('cc.unsupported')) {
  const row = el('div', null, 'ccDisabledRow');
  row.setAttribute('aria-disabled', 'true');
  const title = el('span', label, 'ccDisabledLabel');
  const badge = el('span', reason, 'ccBadgeUnsupported');
  row.append(title, badge);
  return row;
}

function statusInfoRow(label, value) {
  const row = el('div', null, 'field ccInfoRow');
  row.append(el('span', label), el('span', value, 'ccValue'));
  return row;
}

function soundIsActive(getPrefs) {
  const prefs = getPrefs();
  const video = $('screen');
  return Boolean(prefs?.audio && video && !video.muted);
}

export function installControlCenter({
  panel,
  content,
  zoom,
  touchViewer,
  input,
  getHost,
  getDisplay,
  getPrefs,
  getSwapCtrlCmd,
  setSwapCtrlCmd,
  getCurrent,
  save,
  setDataSaver,
  fallbackToH264,
  refreshHud,
  subscribeRtcStats,
  copyQuality,
  getLatestRtcStats,
  openPanel,
  closePanel,
  mountDisplayContent,
  disposeDisplayModes,
  mountUpdateContent,
  getUpdate,
}) {
  let activeCategory = 'display';
  let disposeActiveTab = null;
  let syncDataSaverTab = null;
  let syncSoundTab = null;
  let syncUpdateTab = null;
  let refreshSummaryBar = null;
  let isOpenInPanel = false;

  function cleanupTab() {
    disposeActiveTab?.();
    disposeActiveTab = null;
    syncDataSaverTab = null;
    syncSoundTab = null;
    syncUpdateTab = null;
  }

  function renderSummary(summaryEl) {
    const display = getDisplay();
    const prefs = getPrefs();
    summaryEl.replaceChildren();
    const items = [
      [
        t('cc.summary.display'),
        display ? `${display.name} (${display.width}×${display.height})` : '—',
      ],
      [
        t('cc.summary.mode'),
        prefs ? (prefs.dataSaver ? t('panel.dataSaver') : t('panel.auto')) : '—',
      ],
      [
        t('cc.summary.scale'),
        touchViewer
          ? t('panel.fit')
          : zoom?.viewMode === 'actual'
            ? t('panel.actual')
            : t('panel.fit'),
      ],
      [
        t('cc.summary.sound'),
        prefs ? (soundIsActive(getPrefs) ? t('panel.on') : t('panel.off')) : '—',
      ],
    ];
    for (const [label, value] of items) {
      const chip = el('div', null, 'ccSummaryChip');
      chip.append(el('span', label, 'ccSummaryKey'), el('span', value, 'ccSummaryVal'));
      summaryEl.append(chip);
    }
  }

  function renderDisplayTab(pane) {
    const displayBox = el('div', null, 'ccSection');
    pane.append(displayBox);
    void mountDisplayContent(displayBox, {
      onScaleChange: () => refreshSummaryBar?.(),
      onDisplayUpdated: () => refreshSummaryBar?.(),
    });
    const futureGroup = el('div', null, 'ccDisabledGroup');
    futureGroup.append(
      disabledCapabilityRow(t('cc.display.singleWindow')),
      disabledCapabilityRow(t('cc.display.multiScreen')),
    );
    pane.append(el('div', null, 'panelDivider'), futureGroup);
    disposeActiveTab = () => {
      disposeDisplayModes?.();
    };
  }

  function renderQualityTab(pane) {
    const prefs = getPrefs();
    const host = getHost();
    if (!prefs) return;

    const { syncDataSaverUi } = renderStreamModeField(pane, prefs, (enabled) => {
      setDataSaver(enabled);
      refreshSummaryBar?.();
    });
    syncDataSaverTab = (isSaver) => {
      syncDataSaverUi(isSaver);
      refreshSummaryBar?.();
    };

    renderStatsHudField(pane, { getPrefs, save, refreshHud });

    const hostCodecs = Array.isArray(host?.codecs) ? host.codecs : [];
    const canH264 = hostCodecs.length === 0 || hostCodecs.includes('H264');
    const isH264 = prefs.codec === 'H264';
    pane.append(
      statusInfoRow(t('cc.quality.codec'), isH264 ? 'H.264' : t('cc.quality.codecAuto')),
    );
    const h264Btn = el(
      'button',
      isH264 ? t('cc.quality.h264Active') : t('conn.tryH264'),
      'panelActionBtn',
    );
    h264Btn.type = 'button';
    h264Btn.disabled = isH264 || !canH264;
    h264Btn.onclick = () => {
      if (h264Btn.disabled) return;
      if (fallbackToH264) fallbackToH264();
      else $('fallbackH264Button')?.click();
      closePanel();
    };
    pane.append(h264Btn);

    const futureGroup = el('div', null, 'ccDisabledGroup');
    futureGroup.append(
      disabledCapabilityRow(t('cc.quality.fpsCap')),
      disabledCapabilityRow(t('cc.quality.bitrateCap')),
      disabledCapabilityRow(t('cc.quality.codecSelect')),
    );
    pane.append(el('div', null, 'panelDivider'), futureGroup);
  }

  function renderSoundTab(pane) {
    const soundBtn = $('sound');
    const row = el('div', null, 'field');
    const group = el('div', null, 'segmented');
    group.setAttribute('role', 'group');
    group.setAttribute('aria-label', t('cc.sound.remote'));

    const offBtn = el('button', t('panel.off'));
    offBtn.type = 'button';
    const onBtn = el('button', t('panel.on'));
    onBtn.type = 'button';

    const syncSoundControls = () => {
      const active = soundIsActive(getPrefs);
      const disabled = Boolean(!soundBtn || soundBtn.disabled || !getCurrent()?.id);
      offBtn.setAttribute('aria-pressed', String(!active));
      onBtn.setAttribute('aria-pressed', String(active));
      offBtn.disabled = disabled;
      onBtn.disabled = disabled;
      refreshSummaryBar?.();
    };

    const toggleTo = (wantOn) => {
      if (!soundBtn || soundBtn.disabled) return;
      const active = soundIsActive(getPrefs);
      if (active === wantOn) return;
      soundBtn.click();
      syncSoundControls();
    };

    offBtn.onclick = () => toggleTo(false);
    onBtn.onclick = () => toggleTo(true);

    group.append(offBtn, onBtn);
    row.append(el('span', t('cc.sound.remote')), group);
    pane.append(row);
    syncSoundControls();
    syncSoundTab = syncSoundControls;

    const futureGroup = el('div', null, 'ccDisabledGroup');
    futureGroup.append(
      disabledCapabilityRow(t('cc.sound.mic')),
      disabledCapabilityRow(t('cc.sound.hostVolume')),
    );
    pane.append(el('div', null, 'panelDivider'), futureGroup);
  }

  function renderInputTab(pane) {
    const host = getHost();
    const kbOpen = Boolean(input?.isSoftKeyboardOpen?.());
    const kbRow = el('div', null, 'field');
    const kbBtn = el(
      'button',
      kbOpen ? t('cc.input.closeKeyboard') : t('cc.input.openKeyboard'),
      'ccInlineBtn',
    );
    kbBtn.type = 'button';
    kbBtn.onclick = () => {
      input?.flushPendingTap?.();
      const open = Boolean(input?.isSoftKeyboardOpen?.());
      closePanel();
      if (open) input?.closeSoftKeyboard?.();
      else input?.openSoftKeyboard?.();
    };
    kbRow.append(el('span', t('cc.input.softKeyboard')), kbBtn);
    pane.append(kbRow);

    if (host?.platform === 'windows') {
      renderSendCadButton(pane, { input, closePanel });
    } else {
      pane.append(disabledCapabilityRow(t('panel.sendCad')));
    }

    if (canSwapCtrlCmd(host?.platform, touchViewer)) {
      renderSwapCtrlCmdField(pane, { getSwapCtrlCmd, setSwapCtrlCmd });
    } else {
      pane.append(disabledCapabilityRow(t('panel.swapCtrlCmd'), t('cc.input.swapUnavailable')));
    }

    const futureGroup = el('div', null, 'ccDisabledGroup');
    futureGroup.append(disabledCapabilityRow(t('cc.input.mouseMode')));
    pane.append(el('div', null, 'panelDivider'), futureGroup);
  }

  function renderSecurityTab(pane) {
    const host = getHost();
    pane.append(
      statusInfoRow(t('cc.security.host'), host?.name || '—'),
      statusInfoRow(
        t('cc.security.remoteUnlock'),
        host?.canUnlock ? t('panel.on') : t('panel.off'),
      ),
    );
    const futureGroup = el('div', null, 'ccDisabledGroup');
    futureGroup.append(
      disabledCapabilityRow(t('cc.security.viewOnly')),
      disabledCapabilityRow(t('cc.security.privacyScreen')),
      disabledCapabilityRow(t('cc.security.autoLock')),
    );
    pane.append(el('div', null, 'panelDivider'), futureGroup);
  }

  function renderToolsTab(pane) {
    const diag = renderDiagnosticsDetails({
      panel,
      container: pane,
      touchViewer,
      getHost,
      getSwapCtrlCmd,
      setSwapCtrlCmd,
      getCurrent,
      subscribeRtcStats,
      copyQuality,
      getLatestRtcStats,
      includeSwapCtrlCmd: false,
      includeCopyButton: false,
    });
    const copyCtrl = createCopyDiagnosticsButton({ getCurrent, copyQuality });
    pane.append(copyCtrl.button);

    pane.append(el('div', null, 'panelDivider'));

    const updateSlot = el('div', null, 'ccUpdateSlot');
    const renderUpdateSection = () => {
      updateSlot.replaceChildren();
      const currentUpdate = getUpdate?.();
      const state = currentUpdate?.state || 'available';
      const hasActionable = Boolean(
        currentUpdate &&
          (currentUpdate.available ||
            ['available', 'downloading', 'verifying', 'installing', 'error'].includes(state)),
      );
      if (hasActionable) {
        mountUpdateContent(updateSlot);
      } else {
        const host = getHost();
        const ver = currentUpdate?.current || host?.update?.current || host?.version;
        updateSlot.append(
          statusInfoRow(t('cc.tools.version'), ver ? `v${ver}` : t('cc.tools.unknownVersion')),
          statusInfoRow(t('cc.tools.update'), t('cc.tools.upToDate')),
        );
      }
    };
    renderUpdateSection();
    syncUpdateTab = renderUpdateSection;
    pane.append(updateSlot);

    disposeActiveTab = () => {
      diag.dispose();
      copyCtrl.dispose();
    };
  }

  function open(trigger = $('controlCenterButton')) {
    if (!openPanel(t('toolbar.controlCenter'), trigger, 'control-center')) return false;
    isOpenInPanel = true;

    const shell = el('div', null, 'ccShell');
    const summaryBar = el('div', null, 'ccSummary');
    refreshSummaryBar = () => renderSummary(summaryBar);
    refreshSummaryBar();

    const body = el('div', null, 'ccBody');
    const nav = el('div', null, 'ccNav');
    nav.setAttribute('role', 'tablist');
    nav.setAttribute('aria-label', t('cc.categoriesAria'));

    const pane = el('div', null, 'ccPane');
    pane.setAttribute('role', 'tabpanel');

    const navButtons = new Map();

    const selectCategory = (catId) => {
      cleanupTab();
      activeCategory = catId;
      for (const [id, btn] of navButtons) {
        const selected = id === catId;
        btn.setAttribute('aria-selected', String(selected));
        btn.classList.toggle('active', selected);
      }
      pane.replaceChildren();
      pane.scrollTop = 0;
      switch (catId) {
        case 'display':
          renderDisplayTab(pane);
          break;
        case 'quality':
          renderQualityTab(pane);
          break;
        case 'sound':
          renderSoundTab(pane);
          break;
        case 'input':
          renderInputTab(pane);
          break;
        case 'security':
          renderSecurityTab(pane);
          break;
        case 'tools':
          renderToolsTab(pane);
          break;
      }
    };

    for (const cat of CATEGORIES) {
      const btn = el('button', t(cat.labelKey), 'ccNavBtn');
      btn.type = 'button';
      btn.setAttribute('role', 'tab');
      btn.dataset.category = cat.id;
      btn.onclick = () => selectCategory(cat.id);
      navButtons.set(cat.id, btn);
      nav.append(btn);
    }

    body.append(nav, pane);
    shell.append(summaryBar, body);
    content.append(shell);
    selectCategory(activeCategory);
    return true;
  }

  return {
    open,
    dispose() {
      isOpenInPanel = false;
      cleanupTab();
      refreshSummaryBar = null;
    },
    syncDataSaver(isSaver) {
      if (!isOpenInPanel) return;
      syncDataSaverTab?.(isSaver);
      refreshSummaryBar?.();
    },
    syncSound() {
      if (!isOpenInPanel) return;
      syncSoundTab?.();
      refreshSummaryBar?.();
    },
    syncUpdate() {
      if (!isOpenInPanel) return;
      syncUpdateTab?.();
    },
    syncSummary() {
      if (!isOpenInPanel) return;
      refreshSummaryBar?.();
    },
  };
}
