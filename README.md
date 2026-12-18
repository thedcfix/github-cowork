# Copilot Desktop

Interfaccia desktop per **GitHub Copilot CLI** ispirata a **Claude Desktop**, progettata per Windows con **Electron + React + TypeScript + Tailwind CSS**.

## Funzionalità principali

- **Integrazione nativa GitHub Copilot CLI (ACP)**: comunica con `copilot --acp` tramite JSON-RPC 2.0 su stdio, con streaming in tempo reale, tool calls espandibili, gestione permessi (`Chiedi` / `Automatico` / `Sola lettura`) e risposte alle richieste interattive (elicitation).
- **Scelta dinamica di modelli e modalità**: legge i modelli disponibili direttamente dalla sessione Copilot, insieme al livello di ragionamento (*Reasoning Effort*) e alla modalità (*Interactive* / *Plan*).
- **Storico conversazioni persistente e continuazione**: database SQLite locale (`sql.js`) con ricerca full-text, rinomina, pin, eliminazione, esportazione Markdown e ripresa trasparente delle sessioni (`session/load` con fallback contestuale).
- **Creazione documenti di alta qualità (Server MCP `docgen` integrato)**:
  - **Word (`.docx`)**: copertina, KPI grid, callout, tabelle stilizzate, intestazioni e piè di pagina con numerazione.
  - **Excel (`.xlsx`)**: multi-foglio, formule Excel reali (`SUM`, medie, margini), formattazione valuta/percentuale, intestazioni bloccate e auto-larghezza colonne.
  - **PowerPoint (`.pptx`)**: slide 16:9 widescreen con layout diversificati (`title`, `kpi_grid`, `two_column`, `table`, `chart`, `timeline`, `closing`) e note del relatore.
  - **PDF (`.pdf`)**: layout editoriale renderizzato da Chromium (`BrowserWindow.webContents.printToPDF`) con fallback `pdfkit`.
- **Pannello Artifact integrato**: anteprima diretta di PDF, Word, Excel (multi-foglio) e PowerPoint (slide + note), con azioni rapide *Apri*, *Salva con nome* e *Mostra in cartella*.
- **Interfaccia Claude-style**: lingua italiana, tema Chiaro caldo e Scuro commutabili, allegati file/immagini con drag & drop, workspace opzionale per singola chat.

## Requisiti

- Windows 10/11
- [Node.js](https://nodejs.org/) 20+
- [GitHub Copilot CLI](https://docs.github.com/en/copilot/how-tos/copilot-cli) (`copilot` disponibile nel `PATH` o configurabile dalle Impostazioni)

> Se non hai ancora effettuato l'accesso a Copilot CLI, l'app mostra un banner di onboarding guidato per eseguire `copilot login` e riconnettersi.

## Comandi

```powershell
# Installazione dipendenze
npm install

# Avvio in modalità sviluppo
npm run dev

# Verifica TypeScript (Main + Renderer)
npm run typecheck

# Esecuzione test automatizzati (Vitest)
npm test

# Build di produzione (Electron)
npm run build

# Packaging Windows (.exe installer NSIS + versione portabile)
npm run dist:win
```

## Struttura del progetto

- `src/main/`: processo principale Electron, bridge IPC, client ACP (`copilot --acp`), gestore sessioni, database SQLite locale e bridge Chromium PDF.
- `src/mcp/docgen/`: server MCP standalone (`docgen`) con 4 temi coerenti e builder dedicati per Word, Excel, PowerPoint e PDF.
- `src/preload/`: API sicura esposta al renderer tramite `contextBridge`.
- `src/renderer/`: UI React + Tailwind CSS + Zustand (Sidebar, TopBar, ChatView, Composer, ArtifactPanel e anteprime documento).
- `tests/`: test automatizzati per protocollo ACP, persistenza SQLite e validazione dei 4 formati documento.
