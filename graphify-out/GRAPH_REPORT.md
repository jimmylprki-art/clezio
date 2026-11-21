# Graph Report - Projeto Padrão  (2026-11-20)

## Corpus Check
- cluster-only mode — file stats not available

## Summary
- 505 nodes · 1109 edges · 63 communities (24 shown, 39 thin omitted)
- Extraction: 99% EXTRACTED · 1% INFERRED · 0% AMBIGUOUS · INFERRED: 16 edges (avg confidence: 0.8)
- Token cost: 0 input · 0 output

## Community Hubs (Navigation)
- Interface e Telas
- Dependencias e Tooling
- Alarmes e Regras Financeiras
- Dossie Competitivo e Auditoria
- Persistencia e Dados
- Mecanicas WhatsApp e Entrada
- Formatacao e Contexto de IA
- Assessor Local Heuristico
- Integracao Gemini e Assistente
- Caminhos WhatsApp Cloud e Baileys
- Privacidade e Opt-in
- Higiene do Repositorio
- Gate de Verificacao
- eslint.config.js
- importStatement.js
- Firebase Data Connect Skill
- Firebase Firestore Skill
- scripts
- Firebase Crashlytics Skill
- Firebase Auth Basics
- Firebase Remote Config iOS Setup Guide
- Extension to Functions Codebase
- Firebase SQL Connect Skill
- WhatsApp Cloud API (oficial)
- MainActivity.java
- Firebase App Hosting Basics
- Opt-in e LGPD
- App Icon (xxhdpi)
- Firebase Hosting Basics Skill
- Firebase Security Rules Auditor Skill
- Package.swift
- GitHub Copilot Setup
- Other Agents Setup
- Firebase Hosting Basics Skill
- Firebase Security Rules Auditor Skill
- Splash Screen Logo
- App Launcher Icon
- App Icon Round (xxhdpi)
- Refresh Android Studio Local Environment
- Refresh Antigravity Local Environment
- Refresh Claude Code Local Environment
- Refresh Gemini CLI Local Environment
- Refresh Other Local Environment
- Android Studio Setup
- Antigravity Setup
- Claude Code Setup
- Cursor Setup
- Gemini CLI Setup
- GitHub Copilot Setup
- Other Agents Setup
- Deploying to Firebase Hosting
- P2: higiene e documentação
- Firebase App Check
- Firebase Remote Config Skill
- npm run verify — gate lint + build antes do commit

## God Nodes (most connected - your core abstractions)
1. `FinanceProvider()` - 30 edges
2. `Dashboard()` - 26 edges
3. `toNumber()` - 24 edges
4. `round2()` - 22 edges
5. `useFinance()` - 21 edges
6. `brl` - 20 edges
7. `Categories()` - 17 edges
8. `billRemaining()` - 17 edges
9. `react` - 17 edges
10. `Button()` - 14 edges

## Surprising Connections (you probably didn't know these)
- `Modo privacidade (desfoca valores)` --semantically_similar_to--> `Opt-in e LGPD`  [INFERRED] [semantically similar]
  README.md → docs/DOSSIE-CLEZIO.md
- `P1: pergunta de decisão (canIBuy)` --semantically_similar_to--> `Otimizador de cartão (3 critérios auditáveis)`  [INFERRED] [semantically similar]
  docs/DOSSIE-CLEZIO.md → README.md
- `P2: Open Finance e contas` --conceptually_related_to--> `finance.js — regras financeiras puras`  [INFERRED]
  docs/DOSSIE-CLEZIO.md → README.md
- `P1: estado conversacional e identidade` --conceptually_related_to--> `FinanceProvider — estado único e ações`  [INFERRED]
  docs/DOSSIE-CLEZIO.md → README.md
- `Firebase Auth Basics` --references--> `Firestore Security Rules Creation`  [EXTRACTED]
  .claude/skills/firebase-auth-basics/SKILL.md → .agents/skills/firestore-rules-creation/SKILL.md

## Import Cycles
- None detected.

## Hyperedges (group relationships)
- **Agent Setup and Refresh Flow** — claude_skills_firebase_basics_references_setup_android_studio_setup, claude_skills_firebase_basics_references_setup_antigravity_setup, claude_skills_firebase_basics_references_setup_claude_code_setup, claude_skills_firebase_basics_references_setup_cursor_setup, claude_skills_firebase_basics_references_setup_gemini_cli_setup, claude_skills_firebase_basics_references_setup_other_agents_setup, claude_skills_firebase_basics_references_refresh_android_studio_refresh, claude_skills_firebase_basics_references_refresh_antigravity_refresh, claude_skills_firebase_basics_references_refresh_claude_refresh, claude_skills_firebase_basics_references_refresh_gemini_cli_refresh, claude_skills_firebase_basics_references_refresh_other_agents_refresh [EXTRACTED 1.00]
- **Android Launcher Icons** — android_app_src_main_res_mipmap_xxhdpi_ic_launcher, android_app_src_main_res_mipmap_xxhdpi_ic_launcher_foreground, android_app_src_main_res_mipmap_xxhdpi_ic_launcher_round [EXTRACTED 1.00]
- **P0 — bloqueadores de publicação** — docs_dossie_clezio_p0_bundle_key, docs_dossie_clezio_p0_firestore_auth, docs_dossie_clezio_p0_clock_skew, docs_dossie_clezio_p0_lgpd_layer [EXTRACTED 1.00]
- **P1 — maiores ganhos de produto** — docs_dossie_clezio_p1_alarm_whatsapp, docs_dossie_clezio_p1_parser_ingestion, docs_dossie_clezio_p1_conversation_state, docs_dossie_clezio_p1_canibuy [EXTRACTED 1.00]
- **Checklist técnico obrigatório do WhatsApp** — docs_dossie_clezio_webhook_verification, docs_dossie_clezio_idempotencia, docs_dossie_clezio_csw_24h, docs_dossie_clezio_lgpd_optin, docs_dossie_clezio_stable_button_ids, docs_dossie_clezio_media_download [EXTRACTED 1.00]
- **Firebase Core Data Services** — claude_skills_firebase_data_connect_skill [INFERRED 0.80]
- **Firebase Observability Stack** — agents_skills_firebase_crashlytics_skill, firebase_remote_config_skill [INFERRED 0.80]
- **Firebase Security Rules Lifecycle** — claude_skills_firestore_rules_creation_skill, claude_skills_firebase_security_rules_auditor_skill [INFERRED 0.85]
- **Firebase Agent Skills Suite** — agents_skills_firestore_rules_creation_skill, agents_skills_xcode_project_setup_skill, claude_skills_extension_to_functions_codebase_skill, claude_skills_firebase_ai_logic_basics_skill, claude_skills_firebase_analytics_skill, claude_skills_firebase_app_hosting_basics_skill, claude_skills_firebase_auth_basics_skill, claude_skills_firebase_basics_skill [INFERRED 0.90]
- **Firebase Database Solutions** — agents_skills_firebase_data_connect_skill [INFERRED 0.90]
- **Firebase Mobile SDK Setup Flow** — claude_skills_firebase_remote_config_basics_references_android_setup_android_setup, claude_skills_firebase_remote_config_basics_references_ios_setup_ios_setup, claude_skills_xcode_project_setup_skill [INFERRED 0.90]

## Communities (63 total, 39 thin omitted)

### Community 0 - "Interface e Telas"
Cohesion: 0.11
Nodes (53): lucide-react, react, App(), AlertStrip(), AppShell(), BellDot(), MonthSwitcher(), SyncBadge() (+45 more)

### Community 1 - "Dependencias e Tooling"
Cohesion: 0.10
Nodes (44): vitest, alertsFor(), notificationPermission(), notificationsSupported(), requestNotificationPermission(), showNotification(), contextAsText(), summarizeForAI() (+36 more)

### Community 2 - "Alarmes e Regras Financeiras"
Cohesion: 0.13
Nodes (35): playAlarmTone(), upcomingAlerts(), connectAuth(), createRecaptchaVerifier(), sendPhoneCode(), signInWithEmail(), signOutUser(), signUpWithEmail() (+27 more)

### Community 3 - "Dossie Competitivo e Auditoria"
Cohesion: 0.10
Nodes (34): Assistant(), consumedAsks, DraftCard(), MessageBubble(), useSpeech(), CATEGORY_NAMES, CATEGORY_TREE, todayISO() (+26 more)

### Community 4 - "Persistencia e Dados"
Cohesion: 0.07
Nodes (25): Dinzo, Dossiê Clézio — competitivo, WhatsApp e auditoria, Plano de execução (Fases 0 a 4), Financinha, Proxy serverless da Gemini, Jota, Download de mídia (media_id 7 dias / URL 5 min), Meu Assessor (+17 more)

### Community 5 - "Mecanicas WhatsApp e Entrada"
Cohesion: 0.08
Nodes (25): admin, { onSchedule }, buckets, CATEGORY_NAMES, EXTRACTION_SCHEMA, geminiProxy(), { GoogleGenAI }, { onRequest } (+17 more)

### Community 6 - "Formatacao e Contexto de IA"
Cohesion: 0.10
Nodes (15): alertsFor() como Cloud Function agendada, Janela de atendimento 24h (CSW), Modelo de dados users / conversations / pendingConfirmations / webhookEvents, Idempotência por message.id, Custo por mensagem entregue, HTML shell do app Clézio (index.html), main.jsx — ponto de entrada do módulo, Escada de alarme 10/7/1/0 dias (+7 more)

### Community 7 - "Assessor Local Heuristico"
Cohesion: 0.11
Nodes (19): Xcode Project Setup, Flutter Setup for AI Logic, iOS Setup for AI Logic, TTS Generation with Gemini, Android Usage Patterns for AI Logic, Web Usage Patterns for AI Logic, Firebase AI Logic Basics, Android Screen View Logging (+11 more)

### Community 8 - "Integracao Gemini e Assistente"
Cohesion: 0.12
Nodes (17): dependencies, @capacitor/camera@^8.2.6, @capacitor/cli@^8.6.2, @capacitor/push-notifications@^8.1.3, @capacitor/splash-screen@^8.0.2, @capacitor/status-bar@^8.0.4, firebase@^13.4.0, lucide-react@^1.73.0 (+9 more)

### Community 9 - "Caminhos WhatsApp Cloud e Baileys"
Cohesion: 0.18
Nodes (12): devDependencies, eslint@^9.39.0, tailwindcss@^4.3.5, @tailwindcss/vite@^4.3.5, vite@^8.3.8, @vitejs/plugin-react@^5.1.0, vitest@^5.1.1, eslint (+4 more)

### Community 10 - "Privacidade e Opt-in"
Cohesion: 0.17
Nodes (11): @capacitor/android@^8.6.2, @capacitor/core@^8.6.2, @capacitor/local-notifications@^8.3.1, description, name, private, type, version (+3 more)

### Community 12 - "Gate de Verificacao"
Cohesion: 0.33
Nodes (8): addCrashlyticsRunScriptBuildPhase(), hasCrashlyticsRunScriptBuildPhase(), isUserScriptSandboxingEnabled(), main(), setDwarfWithDsymDebugInformationFormat(), Foundation, PathKit, XcodeProj

### Community 13 - "eslint.config.js"
Cohesion: 0.18
Nodes (10): @eslint/js@^9.39.0, eslint-plugin-react@^7.37.5, eslint-plugin-react-hooks@^7.0.1, eslint-plugin-react-refresh@^0.4.24, globals@^16.5.0, @eslint/js, eslint-plugin-react, eslint-plugin-react-hooks (+2 more)

### Community 14 - "importStatement.js"
Cohesion: 0.38
Nodes (9): detectDelimiter(), normalizeCsvAmount(), normalizeCsvDate(), parseCSV(), parseOFX(), parseOfxDate(), parseStatement(), splitCsvLine() (+1 more)

### Community 15 - "Firebase Data Connect Skill"
Cohesion: 0.20
Nodes (10): Firebase Data Connect Skill, Data Connect Cloud Functions Integration, Data Connect Configuration Reference, Data Connect Seeding Reference, Data Connect Native SQL Reference, Data Connect Operations Reference, Data Connect Realtime Reference, Data Connect Schema Reference (+2 more)

### Community 16 - "Firebase Firestore Skill"
Cohesion: 0.20
Nodes (10): Firebase Firestore Skill, Cloud Firestore Skill, Firestore Enterprise Android SDK, Firestore Enterprise Data Model, Firestore Enterprise Flutter Setup, Firestore Enterprise Indexes, Firestore Enterprise iOS Setup, Firestore Enterprise Provisioning (+2 more)

### Community 17 - "scripts"
Cohesion: 0.22
Nodes (9): scripts, build, cap:android, cap:sync, dev, lint, preview, test (+1 more)

### Community 18 - "Firebase Crashlytics Skill"
Cohesion: 0.38
Nodes (7): Firebase Crashlytics Skill, Firebase Web Setup Guide, Firebase Crashlytics Skill, Crashlytics Android Setup, Crashlytics iOS Setup, Crashlytics Web Setup, firebase.js

### Community 19 - "Firebase Auth Basics"
Cohesion: 0.29
Nodes (7): Firestore Security Rules Creation, Android Client SDK for Auth, Web Client SDK for Auth, Flutter Setup for Auth, iOS Setup for Auth, Auth in Security Rules, Firebase Auth Basics

### Community 20 - "Firebase Remote Config iOS Setup Guide"
Cohesion: 0.29
Nodes (7): Firebase Remote Config - Android Setup Guide (Kotlin), Firebase Remote Config iOS Setup Guide, Remote Config Skill, Xcode Project Setup Skill, Firebase Basics Android Setup, Firebase Basics iOS Setup, Firebase CLI (firebase-tools)

### Community 22 - "Extension to Functions Codebase"
Cohesion: 0.50
Nodes (4): Configuration Migration, Destructuring Compatibility Shim, Signature Mapping, Extension to Functions Codebase

### Community 23 - "Firebase SQL Connect Skill"
Cohesion: 0.50
Nodes (4): schema.gql, Firebase SQL Connect Skill, connector.yaml, dataconnect.yaml

### Community 24 - "WhatsApp Cloud API (oficial)"
Cohesion: 0.50
Nodes (4): Baileys / Evolution API (não oficial), Sunset da On-Premises API, Verificação do webhook (hub.challenge / verify_token), WhatsApp Cloud API (oficial)

### Community 26 - "Firebase App Hosting Basics"
Cohesion: 0.67
Nodes (3): App Hosting Configuration, App Hosting Emulation, Firebase App Hosting Basics

## Knowledge Gaps
- **104 isolated node(s):** `Foundation`, `PathKit`, `PackageDescription`, `Firestore Security Rules Creation`, `Xcode Project Setup Skill` (+99 more)
  These have ≤1 connection - possible missing edges or undocumented components. (Counts symbols only; 169 node(s) total have ≤1 connection when file, concept and rationale nodes are included.)
- **39 thin communities (<3 nodes) omitted from report** — run `graphify query` to explore isolated nodes.

## Suggested Questions
_Questions this graph is uniquely positioned to answer:_

- **Why does `react` connect `Interface e Telas` to `Integracao Gemini e Assistente`, `Alarmes e Regras Financeiras`, `Privacidade e Opt-in`, `Dossie Competitivo e Auditoria`?**
  _High betweenness centrality (0.069) - this node is a cross-community bridge._
- **What connects `Foundation`, `PathKit`, `PackageDescription` to the rest of the system?**
  _104 weakly-connected nodes found - possible documentation gaps or missing edges._
- **Should `Interface e Telas` be split into smaller, more focused modules?**
  _Cohesion score 0.11369622475856014 - nodes in this community are weakly interconnected._
- **Why does `lucide-react` connect `Interface e Telas` to `Integracao Gemini e Assistente`, `Privacidade e Opt-in`, `Dossie Competitivo e Auditoria`?**
  _High betweenness centrality (0.044) - this node is a cross-community bridge._
- **Should `Dependencias e Tooling` be split into smaller, more focused modules?**
  _Cohesion score 0.09506531204644413 - nodes in this community are weakly interconnected._
- **Why does `@google/genai` connect `Mecanicas WhatsApp e Entrada` to `Privacidade e Opt-in`?**
  _High betweenness centrality (0.042) - this node is a cross-community bridge._
- **Should `Alarmes e Regras Financeiras` be split into smaller, more focused modules?**
  _Cohesion score 0.12846068660022147 - nodes in this community are weakly interconnected._