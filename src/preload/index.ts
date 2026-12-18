import { contextBridge, ipcRenderer } from 'electron';
import { IPC_CHANNELS, type DesktopAPI } from '../shared/ipc';

function subscribe<T>(channel: string, cb: (payload: T) => void): () => void {
  const listener = (_event: Electron.IpcRendererEvent, payload: T): void => cb(payload);
  ipcRenderer.on(channel, listener);
  return () => {
    ipcRenderer.removeListener(channel, listener);
  };
}

const api: DesktopAPI = {
  getCopilotStatus: () => ipcRenderer.invoke(IPC_CHANNELS.COPILOT_GET_STATUS),
  reconnectCopilot: () => ipcRenderer.invoke(IPC_CHANNELS.COPILOT_RECONNECT),
  launchCopilotLogin: () => ipcRenderer.invoke(IPC_CHANNELS.COPILOT_LAUNCH_LOGIN),
  getSessionConfig: (chatId, modelOverride) => ipcRenderer.invoke(IPC_CHANNELS.COPILOT_GET_CONFIG, chatId, modelOverride),
  onCopilotStatusChanged: (cb) => subscribe(IPC_CHANNELS.COPILOT_STATUS_CHANGED, cb),

  listChats: (searchQuery) => ipcRenderer.invoke(IPC_CHANNELS.CHATS_LIST, searchQuery),
  getChat: (chatId) => ipcRenderer.invoke(IPC_CHANNELS.CHATS_GET, chatId),
  createChat: (options) => ipcRenderer.invoke(IPC_CHANNELS.CHATS_CREATE, options),
  updateChat: (chatId, patch) => ipcRenderer.invoke(IPC_CHANNELS.CHATS_UPDATE, chatId, patch),
  deleteChat: (chatId) => ipcRenderer.invoke(IPC_CHANNELS.CHATS_DELETE, chatId),
  exportChatMarkdown: (chatId) => ipcRenderer.invoke(IPC_CHANNELS.CHATS_EXPORT_MD, chatId),

  sendMessage: (payload) => ipcRenderer.invoke(IPC_CHANNELS.CHAT_SEND_MESSAGE, payload),
  steerMessage: (payload) => ipcRenderer.invoke(IPC_CHANNELS.CHAT_STEER_MESSAGE, payload),
  enqueueMessage: (payload) => ipcRenderer.invoke(IPC_CHANNELS.CHAT_ENQUEUE_MESSAGE, payload),
  removeQueuedMessage: (payload) => ipcRenderer.invoke(IPC_CHANNELS.CHAT_REMOVE_QUEUED, payload),
  promoteQueuedMessage: (payload) => ipcRenderer.invoke(IPC_CHANNELS.CHAT_PROMOTE_QUEUED, payload),
  cancelGeneration: (chatId) => ipcRenderer.invoke(IPC_CHANNELS.CHAT_CANCEL, chatId),
  setChatConfig: (payload) => ipcRenderer.invoke(IPC_CHANNELS.CHAT_SET_CONFIG, payload),
  onStreamEvent: (cb) => subscribe(IPC_CHANNELS.CHAT_STREAM_EVENT, cb),

  onPermissionRequest: (cb) => subscribe(IPC_CHANNELS.CHAT_PERMISSION_REQUEST, cb),
  respondPermission: (payload) => ipcRenderer.invoke(IPC_CHANNELS.CHAT_PERMISSION_RESPOND, payload),
  onElicitationRequest: (cb) => subscribe(IPC_CHANNELS.CHAT_ELICITATION_REQUEST, cb),
  respondElicitation: (payload) => ipcRenderer.invoke(IPC_CHANNELS.CHAT_ELICITATION_RESPOND, payload),

  getArtifactPreview: (artifactId) => ipcRenderer.invoke(IPC_CHANNELS.ARTIFACT_GET_PREVIEW, artifactId),
  getFilePreview: (filePath) => ipcRenderer.invoke(IPC_CHANNELS.FILE_GET_PREVIEW, filePath),
  openArtifactExternal: (filePath) => ipcRenderer.invoke(IPC_CHANNELS.ARTIFACT_OPEN_EXTERNAL, filePath),
  showArtifactInFolder: (filePath) => ipcRenderer.invoke(IPC_CHANNELS.ARTIFACT_SHOW_IN_FOLDER, filePath),
  saveArtifactAs: (filePath, defaultName) => ipcRenderer.invoke(IPC_CHANNELS.ARTIFACT_SAVE_AS, filePath, defaultName),
  pickWorkspaceFolder: () => ipcRenderer.invoke(IPC_CHANNELS.DIALOG_PICK_WORKSPACE),
  pickAttachmentFiles: () => ipcRenderer.invoke(IPC_CHANNELS.DIALOG_PICK_FILES),
  prepareDroppedFile: (filePath) => ipcRenderer.invoke(IPC_CHANNELS.DIALOG_PREPARE_FILE, filePath),

  getSettings: () => ipcRenderer.invoke(IPC_CHANNELS.SETTINGS_GET),
  updateSettings: (patch) => ipcRenderer.invoke(IPC_CHANNELS.SETTINGS_UPDATE, patch),

  listMemories: () => ipcRenderer.invoke(IPC_CHANNELS.MEMORIES_LIST),
  addMemory: (payload) => ipcRenderer.invoke(IPC_CHANNELS.MEMORIES_ADD, payload),
  updateMemory: (payload) => ipcRenderer.invoke(IPC_CHANNELS.MEMORIES_UPDATE, payload),
  deleteMemory: (id) => ipcRenderer.invoke(IPC_CHANNELS.MEMORIES_DELETE, id),
  clearMemories: () => ipcRenderer.invoke(IPC_CHANNELS.MEMORIES_CLEAR),
  onMemoriesChanged: (cb) => subscribe(IPC_CHANNELS.MEMORIES_CHANGED, cb)
};

contextBridge.exposeInMainWorld('desktopApi', api);
