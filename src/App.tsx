import { useState } from "react";
import { Settings as SettingsIcon } from "lucide-react";
import { FileStep } from "@/components/FileStep";
import { MessageCard } from "@/components/MessageCard";
import { ProgressCard } from "@/components/ProgressCard";
import { ResultView } from "@/components/ResultView";
import { SettingsSheet } from "@/components/SettingsSheet";
import { WelcomeCard } from "@/components/WelcomeCard";
import { Button } from "@/components/ui/button";
import { useFileDrop } from "@/hooks/useFileDrop";
import { useLocalModels } from "@/hooks/useLocalModels";
import { usePlatform } from "@/hooks/usePlatform";
import { useSettings } from "@/hooks/useSettings";
import { useTranscription } from "@/hooks/useTranscription";
import { enabledCloud } from "@/lib/cloud";
import { overallFraction, stageLabel } from "@/lib/messages";

function App() {
  const platform = usePlatform();
  const hasLocalEngine = platform?.localEngine !== undefined;
  const settings = useSettings(hasLocalEngine, platform?.secrets ?? null);
  const local = useLocalModels(platform, settings.chosenModel);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [focusCloud, setFocusCloud] = useState(false);

  const { mode } = settings;
  const hasCode = enabledCloud(settings, platform?.httpFetch !== undefined).any;
  // En la nube sin código aún se puede transcribir en el equipo si el motor está listo.
  const localUsable = hasLocalEngine && local.activeReady;
  const needsAccessCode = mode === "cloud" && !hasCode && !localUsable;
  const canStart = mode === "local" ? local.activeReady : hasCode || localUsable;
  const t = useTranscription(platform, settings, local, canStart);

  // Sin los secretos cargados no se decide el modo ni se dice que falta el código.
  const loading =
    platform === null || !settings.secretsLoaded || (mode === "local" && !local.loaded);
  const showWelcome = mode === "local" && !local.activeReady;
  const showFileStep = !loading && !t.busy && !t.output && !t.error && !t.cancelled && !showWelcome;
  const hovering = useFileDrop(platform, showFileStep, t.selectFile);

  const openSettings = (cloud: boolean) => {
    setFocusCloud(cloud);
    setSettingsOpen(true);
  };

  let content;
  if (loading) {
    content = null;
  } else if (t.phase !== "idle") {
    const phase = t.phase;
    const fraction = phase === "preparing" ? t.prepareProgress : overallFraction(t.jobProgress);
    content = (
      <ProgressCard
        fileName={t.file?.name ?? ""}
        stage={stageLabel(phase, t.jobProgress)}
        fraction={fraction}
        remainingSec={t.remainingSec}
        notice={t.notice}
        onCancel={t.cancel}
      />
    );
  } else if (t.output) {
    content = (
      <ResultView
        output={t.output}
        copied={t.copied}
        exporting={t.exporting}
        actionError={t.actionError}
        onCopy={t.copy}
        onExport={t.exportFile}
        onNew={t.reset}
      />
    );
  } else if (t.error) {
    content = (
      <MessageCard
        kind="error"
        message={t.error}
        actionLabel="Volver a intentar"
        onAction={t.file ? t.start : t.dismissMessage}
      />
    );
  } else if (t.cancelled) {
    content = (
      <MessageCard
        kind="info"
        message="Transcripción cancelada."
        actionLabel="Volver"
        onAction={t.dismissMessage}
      />
    );
  } else if (showWelcome) {
    content = (
      <WelcomeCard
        sizeBytes={local.activeInfo?.sizeBytes ?? null}
        reason={local.recommendation?.reason ?? null}
        download={local.download}
        error={local.error}
        onDownload={() => local.downloadModel(local.activeModel)}
        onCancel={local.cancelDownload}
        onUseCloud={() => {
          settings.setMode("cloud");
          openSettings(true);
        }}
      />
    );
  } else {
    content = (
      <FileStep
        fileName={t.file?.name ?? null}
        hovering={hovering}
        mode={mode}
        language={settings.language}
        needsAccessCode={needsAccessCode}
        hasLocalEngine={hasLocalEngine}
        onPick={t.pickFile}
        onStart={t.start}
        onLanguageChange={settings.setLanguage}
        onOpenCloudSettings={() => openSettings(true)}
      />
    );
  }

  return (
    <main className="mx-auto flex min-h-screen max-w-2xl flex-col gap-8 p-6">
      <header className="flex items-center justify-between">
        <h1 className="text-2xl font-semibold tracking-tight">Escriba</h1>
        <Button
          variant="ghost"
          size="icon"
          aria-label="Ajustes"
          onClick={() => openSettings(false)}
        >
          <SettingsIcon />
        </Button>
      </header>

      <div className="flex flex-1 flex-col justify-center pb-12">{content}</div>

      <SettingsSheet
        open={settingsOpen}
        onOpenChange={setSettingsOpen}
        settings={settings}
        local={local}
        hasLocalEngine={hasLocalEngine}
        hasHttpFetch={platform?.httpFetch !== undefined}
        busy={t.busy}
        focusCloud={focusCloud}
      />
    </main>
  );
}

export default App;
