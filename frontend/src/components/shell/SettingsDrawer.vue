<script setup lang="ts">
import { ref, watch } from 'vue'
import { Server, RotateCcw, ShieldCheck, PlugZap, Unplug } from 'lucide-vue-next'
import { useLabStore } from '@/contracts'
import SlideDrawer from '@/components/ui/SlideDrawer.vue'
import LabButton from '@/components/ui/LabButton.vue'

const store = useLabStore()

const urlInput = ref(store.backendUrl)
const seedInput = ref(String(store.seed))
const isConnecting = ref(false)
const confirmReset = ref(false)
const urlError = ref('')

watch(
  () => store.settingsOpen,
  (isOpen) => {
    if (isOpen) {
      urlInput.value = store.backendUrl
      seedInput.value = String(store.seed)
      urlError.value = ''
      confirmReset.value = false
    }
  }
)

async function handleConnect() {
  const trimmed = urlInput.value.trim()
  if (!trimmed) {
    urlError.value = '请输入有效的后端服务地址，例如 http://127.0.0.1:8000'
    return
  }
  if (!/^https?:\/\/.+/.test(trimmed)) {
    urlError.value = '地址需要以 http:// 或 https:// 开头'
    return
  }
  urlError.value = ''
  isConnecting.value = true
  try {
    await store.connectBackend(trimmed)
  } finally {
    isConnecting.value = false
  }
}

function handleDisconnect() {
  store.disconnectBackend()
}

function applySeed(value: number) {
  const safe = Number.isFinite(value) ? Math.max(0, Math.floor(value)) : 42
  seedInput.value = String(safe)
  store.setSeed(safe)
}

function handleSeedBlur() {
  const parsed = Number(seedInput.value)
  applySeed(Number.isNaN(parsed) ? 42 : parsed)
}

function handleResetProgress() {
  if (!confirmReset.value) {
    confirmReset.value = true
    return
  }
  store.resetMissionProgress()
  confirmReset.value = false
}
</script>

<template>
  <SlideDrawer
    :open="store.settingsOpen"
    title="实验环境设置"
    subtitle="配置运行引擎模式、随机种子与本地学习记录"
    width="440px"
    @close="store.setSettingsOpen(false)"
  >
    <div class="settings-content pane-scroll">
      <!-- Engine & Backend Connection -->
      <section class="settings-section">
        <div class="section-head">
          <Server :size="15" class="section-icon" />
          <h3>运行引擎与后端连接</h3>
        </div>

        <div class="engine-status-row">
          <span class="status-key">当前引擎</span>
          <span
            class="engine-tag mono"
            :class="store.engineKind === 'live-backend' ? 'is-live' : 'is-mock'"
          >
            {{
              store.engineKind === 'live-backend'
                ? 'Live FastAPI + LangGraph'
                : 'Mock Engine (Browser)'
            }}
          </span>
        </div>

        <p class="status-message">{{ store.backendStatusMessage }}</p>

        <div class="lab-field">
          <label class="lab-label" for="backend-url-input">后端服务地址</label>
          <input
            id="backend-url-input"
            v-model="urlInput"
            type="url"
            class="lab-input mono"
            placeholder="http://127.0.0.1:8000"
            autocomplete="off"
          />
          <span v-if="urlError" class="lab-error-text">{{ urlError }}</span>
        </div>

        <div class="button-row">
          <LabButton
            variant="primary"
            size="md"
            :disabled="isConnecting"
            data-testid="connect-backend-btn"
            @click="handleConnect"
          >
            <PlugZap :size="14" />
            <span>{{ isConnecting ? '连接检测中...' : '连接后端' }}</span>
          </LabButton>

          <LabButton
            variant="secondary"
            size="md"
            :disabled="!store.backendConnected && store.engineKind === 'mock-browser'"
            data-testid="disconnect-backend-btn"
            @click="handleDisconnect"
          >
            <Unplug :size="14" />
            <span>断开并切回 Mock</span>
          </LabButton>
        </div>

        <div class="security-note">
          <ShieldCheck :size="15" class="note-icon" />
          <p>
            本页面默认使用浏览器内置 Mock Engine，加载时不会自动探测外部服务。模型 API Key
            仅由后端服务端从其环境变量读取，前端不会采集、保存或传输任何第三方凭证；若后端连接不可用，将自动平滑回退到
            Mock 模式。
          </p>
        </div>
      </section>

      <!-- Deterministic Seed -->
      <section class="settings-section">
        <div class="section-head">
          <h3>确定性实验种子 (Seed)</h3>
        </div>

        <p class="section-desc">
          相同的目标文本配合相同的 Seed，将复现一致的任务拆解结构、Mock 耗时分布与评估结果。
        </p>

        <div class="seed-row">
          <div class="lab-field seed-input-wrap">
            <label class="lab-label" for="seed-input">当前 Seed</label>
            <input
              id="seed-input"
              v-model="seedInput"
              type="number"
              min="0"
              step="1"
              class="lab-input mono-num"
              @blur="handleSeedBlur"
              @keydown.enter="handleSeedBlur"
            />
          </div>

          <div class="seed-presets">
            <span class="lab-label">常用预设</span>
            <div class="preset-chips">
              <button
                v-for="presetSeed in [42, 108, 2025]"
                :key="presetSeed"
                type="button"
                class="seed-chip mono-num"
                :class="{ 'is-active': store.seed === presetSeed }"
                @click="applySeed(presetSeed)"
              >
                {{ presetSeed }}
              </button>
            </div>
          </div>
        </div>
      </section>

      <!-- Local Progress -->
      <section class="settings-section">
        <div class="section-head">
          <RotateCcw :size="15" class="section-icon" />
          <h3>本地学习进度</h3>
        </div>

        <div class="engine-status-row">
          <span class="status-key">已完成学习任务</span>
          <span class="mono-num progress-count">
            {{ store.completedMissionIds.length }} / {{ store.missions.length }}
          </span>
        </div>

        <p class="section-desc">
          学习任务完成记录与最近一次任务计划保存在当前浏览器的本地存储中。
        </p>

        <div class="button-row">
          <LabButton variant="danger" size="sm" @click="handleResetProgress">
            <RotateCcw :size="13" />
            <span>{{ confirmReset ? '再次点击确认清空进度' : '重置本地进度' }}</span>
          </LabButton>
          <LabButton
            v-if="confirmReset"
            variant="ghost"
            size="sm"
            @click="confirmReset = false"
          >
            取消
          </LabButton>
        </div>
      </section>
    </div>
  </SlideDrawer>
</template>

<style scoped>
.settings-content {
  flex: 1;
  padding: 16px;
  display: flex;
  flex-direction: column;
  gap: 0;
}

.settings-section {
  display: flex;
  flex-direction: column;
  gap: 12px;
  padding: 16px 0;
  border-bottom: 1px solid var(--border-subtle);
}

.settings-section:first-child {
  padding-top: 4px;
}

.settings-section:last-child {
  border-bottom: none;
}

.section-head {
  display: flex;
  align-items: center;
  gap: 8px;
}

.section-icon {
  color: var(--accent-highlight);
  flex-shrink: 0;
}

.section-desc {
  font-size: 12.5px;
  color: var(--ink-secondary);
  line-height: 1.55;
}

.engine-status-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  padding: 8px 10px;
  background-color: var(--bg-well);
  border: 1px solid var(--border-subtle);
  border-radius: var(--radius-panel);
}

.status-key {
  font-size: 12.5px;
  color: var(--ink-secondary);
}

.engine-tag {
  font-size: 11.5px;
  font-weight: 500;
  padding: 2px 7px;
  border-radius: var(--radius-control);
}

.engine-tag.is-mock {
  background-color: var(--status-ready-tint);
  color: var(--status-ready);
}

.engine-tag.is-live {
  background-color: var(--status-completed-tint);
  color: var(--status-completed);
}

.status-message {
  font-size: 12.5px;
  color: var(--ink-secondary);
  line-height: 1.5;
}

.button-row {
  display: flex;
  align-items: center;
  gap: 8px;
  flex-wrap: wrap;
}

.security-note {
  display: flex;
  align-items: flex-start;
  gap: 8px;
  padding: 10px 12px;
  background-color: var(--bg-well);
  border: 1px solid var(--border-subtle);
  border-radius: var(--radius-panel);
  font-size: 12px;
  color: var(--ink-secondary);
  line-height: 1.55;
}

.note-icon {
  color: var(--status-completed);
  flex-shrink: 0;
  margin-top: 2px;
}

.seed-row {
  display: grid;
  grid-template-columns: 140px minmax(0, 1fr);
  gap: 12px;
  align-items: end;
}

.seed-presets {
  display: flex;
  flex-direction: column;
  gap: 6px;
}

.preset-chips {
  display: flex;
  gap: 6px;
}

.seed-chip {
  height: 32px;
  padding: 0 10px;
  border-radius: var(--radius-control);
  border: 1px solid var(--border-button);
  background-color: var(--bg-surface);
  color: var(--ink-secondary);
  font-size: 12.5px;
  transition:
    background-color var(--transition-fast),
    border-color var(--transition-fast),
    color var(--transition-fast);
}

.seed-chip:hover {
  background-color: var(--bg-active);
  color: var(--ink-primary);
}

.seed-chip.is-active {
  background-color: var(--accent-tint);
  border-color: var(--accent-border);
  color: var(--ink-primary);
}

.progress-count {
  font-size: 13px;
  font-weight: 600;
  color: var(--ink-primary);
}
</style>
