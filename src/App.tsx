import { useEffect, useRef, useState } from "react";
import { Settings as SettingsIcon } from "lucide-react";
import { QuickModeWizard } from "@/components/QuickModeWizard";
import { FileStep } from "@/components/FileStep";
import { MessageCard } from "@/components/MessageCard";
import { RecentList } from "@/components/RecentList";
import { ResumeCard } from "@/components/ResumeCard";
import { ProgressCard } from "@/components/ProgressCard";
import { ResultView } from "@/components/ResultView";
import { SettingsSheet } from "@/components/SettingsSheet";
import { WelcomeCard } from "@/components/WelcomeCard";
import { Button } from "@/components/ui/button";
import { useFileDrop } from "@/hooks/useFileDrop";
import { useGuessedDuration } from "@/hooks/useGuessedDuration";
import { useLocalModels } from "@/hooks/useLocalModels";
import { usePlatform } from "@/hooks/usePlatform";
import { useSettings } from "@/hooks/useSettings";
import { useTranscription } from "@/hooks/useTranscription";
import { enabledCloud } from "@/lib/cloud";
import { overallFraction, stageAnnouncement, stageLabel } from "@/lib/messages";
import { formatDuration } from "@/core";

const HINT_DISMISSED_KEY = "escriba.quickModeHintDismissed";
/** Por encima de esta estimación local (s) se sugiere el modo rápido. */
const HINT_MIN_SECONDS = 10 * 60;

function readHintDismissed(): boolean {
  try {
    return localStorage.getItem(HINT_DISMISSED_KEY) === "1";
  } catch {
    return false;
  }
}

function App() {
  const platform = usePlatform();
  const platformHasEngine = platform?.localEngine !== undefined;
  const storedSettings = useSettings(platformHasEngine, platform?.secrets ?? null);
  const local = useLocalModels(platform, storedSettings.chosenModel);
  // Procesador sin AVX2: el motor local se trata como inexistente y el modo es siempre la nube
  // (aunque lo guardado sea "local", por si el usuario vuelve a un equipo compatible).
  const localUnsupported = platformHasEngine && !local.supported;
  const hasLocalEngine = platformHasEngine && local.supported;
  const settings = localUnsupported
    ? { ...storedSettings, mode: "cloud" as const }
    : storedSettings;
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [focusCloud, setFocusCloud] = useState(false);
  const [wizardOpen, setWizardOpen] = useState(false);
  const [openMoreServices, setOpenMoreServices] = useState(false);
  const [hintDismissed, setHintDismissed] = useState(readHintDismissed);
  // Pidiendo confirmación para empezar de cero con una transcripción a medias guardada.
  const [confirmingDiscard, setConfirmingDiscard] = useState(false);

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
  // En un procesador sin AVX2 la bienvenida explica la situación y lleva al modo rápido.
  const showWelcome = (mode === "local" && !local.activeReady) || (localUnsupported && !hasCode);
  const showFileStep =
    !loading &&
    !t.busy &&
    !t.output &&
    !t.error &&
    !t.cancelled &&
    !t.justCancelled &&
    !showWelcome;
  const hovering = useFileDrop(platform, showFileStep, t.selectFile);

  const openSettings = (cloud: boolean) => {
    setFocusCloud(cloud);
    setOpenMoreServices(false);
    setSettingsOpen(true);
  };

  // Sugerencia del modo rápido: archivo largo, modo local y ningún servicio en la nube.
  const guessedSec = useGuessedDuration(platform, t.file);
  const localSecPerHour = local.estimates[local.activeModel];
  const localEstimate =
    guessedSec !== null && localSecPerHour !== undefined
      ? (guessedSec / 3600) * localSecPerHour
      : null;
  const quickModeHint =
    mode === "local" &&
    !hasCode &&
    !hintDismissed &&
    localEstimate !== null &&
    localEstimate > HINT_MIN_SECONDS
      ? formatDuration(localEstimate).replace(/^~/, "")
      : null;
  const dismissHint = () => {
    setHintDismissed(true);
    try {
      localStorage.setItem(HINT_DISMISSED_KEY, "1");
    } catch {
      // Sin almacenamiento: solo en esta sesión.
    }
  };

  let content;
  // Pantalla actual: al cambiar, el foco pasa a la nueva (ver más abajo).
  let screen: string;
  if (loading) {
    screen = "loading";
    content = (
      <p role="status" className="text-muted-foreground text-center text-sm">
        Cargando…
      </p>
    );
  } else if (t.phase !== "idle") {
    screen = "progress";
    const phase = t.phase;
    const fraction = phase === "preparing" ? t.prepareProgress : overallFraction(t.jobProgress);
    content = (
      <ProgressCard
        fileName={t.file?.name ?? ""}
        stage={stageLabel(phase, t.jobProgress)}
        stageAnnouncement={stageAnnouncement(phase, t.jobProgress)}
        // Pausar solo guarda algo útil si ya terminó una parte y quedan más.
        canPause={
          phase === "transcribing" &&
          t.jobProgress !== null &&
          t.jobProgress.totalChunks > 1 &&
          t.jobProgress.completedChunks >= 1
        }
        fraction={fraction}
        remainingSec={t.remainingSec}
        notice={t.notice}
        onPause={t.pause}
        onCancel={t.cancel}
      />
    );
  } else if (t.output) {
    screen = "result";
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
    screen = "error";
    content = (
      <MessageCard
        kind="error"
        message={t.error}
        actionLabel="Volver a intentar"
        onAction={t.file ? t.retry : t.dismissMessage}
      />
    );
  } else if (t.justCancelled) {
    screen = "cancelled";
    content = <MessageCard kind="info" message="Transcripción cancelada." />;
  } else if (t.cancelled) {
    screen = "paused";
    content = (
      <MessageCard
        kind="info"
        message="Transcripción en pausa. Lo que llevas hecho está guardado: puedes continuar cuando quieras."
        actionLabel="Volver"
        onAction={t.dismissMessage}
      />
    );
  } else if (showWelcome) {
    screen = "welcome";
    content = (
      <WelcomeCard
        sizeBytes={local.activeInfo?.sizeBytes ?? null}
        reason={local.recommendation?.reason ?? null}
        download={local.download}
        error={local.error}
        onDownload={() => local.downloadModel(local.activeModel)}
        onCancel={local.cancelDownload}
        unsupported={localUnsupported}
        onSetupQuickMode={() => setWizardOpen(true)}
        onUseCloud={() => {
          settings.setMode("cloud");
          openSettings(true);
        }}
      />
    );
  } else {
    screen = "home";
    content = (
      <div className="space-y-8">
        {t.actionError && (
          <p role="alert" className="text-destructive text-sm">
            {t.actionError}
          </p>
        )}
        {t.pending && (
          <ResumeCard
            job={t.pending}
            needsFile={t.resumeNeedsFile}
            message={t.resumeMessage}
            canContinue={canStart}
            onContinue={t.resumePending}
            onPickFile={t.pickForResume}
            onDiscard={t.discardPending}
          />
        )}
        <FileStep
          fileName={t.file?.name ?? null}
          hovering={hovering}
          mode={mode}
          language={settings.language}
          needsAccessCode={needsAccessCode}
          hasLocalEngine={hasLocalEngine}
          confirmingDiscard={confirmingDiscard && t.pending !== null}
          onConfirmStart={() => {
            setConfirmingDiscard(false);
            t.start();
          }}
          onCancelConfirm={() => setConfirmingDiscard(false)}
          onPick={t.pickFile}
          onClear={t.reset}
          onStart={() => (t.pending ? setConfirmingDiscard(true) : t.start())}
          onLanguageChange={settings.setLanguage}
          onOpenCloudSettings={() => openSettings(true)}
          quickModeHint={quickModeHint}
          onConfigureQuickMode={() => setWizardOpen(true)}
          onDismissQuickModeHint={dismissHint}
        />
        <RecentList entries={t.history} onOpen={t.openHistory} onDelete={t.removeHistory} />
      </div>
    );
  }

  // Al cambiar de pantalla el foco pasa a la nueva, salvo en el primer render (cargando) o
  // con un panel/diálogo abierto, que ya tiene su propio foco.
  const screenRef = useRef<HTMLDivElement>(null);
  const prevScreen = useRef(screen);
  const overlayOpen = settingsOpen || wizardOpen;
  useEffect(() => {
    const prev = prevScreen.current;
    prevScreen.current = screen;
    if (prev !== screen && prev !== "loading" && screen !== "loading" && !overlayOpen) {
      screenRef.current?.focus();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [screen]);

  return (
    <main className="mx-auto flex min-h-screen max-w-2xl flex-col gap-6 p-4 sm:gap-8 sm:p-6">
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

      <div
        ref={screenRef}
        tabIndex={-1}
        className="flex flex-1 flex-col justify-center pb-12 focus:outline-none"
      >
        {content}
      </div>

      <SettingsSheet
        open={settingsOpen}
        onOpenChange={setSettingsOpen}
        settings={settings}
        local={local}
        hasLocalEngine={hasLocalEngine}
        localUnsupported={localUnsupported}
        hasHttpFetch={platform?.httpFetch !== undefined}
        busy={t.busy}
        focusCloud={focusCloud}
        historyCount={t.history.length}
        onClearHistory={t.clearAllHistory}
        httpFetch={platform?.httpFetch}
        onOpenWizard={() => setWizardOpen(true)}
        openMoreServices={openMoreServices}
      />
      <QuickModeWizard
        open={wizardOpen}
        onOpenChange={setWizardOpen}
        platform={platform}
        settings={settings}
        local={local}
        hasLocalEngine={hasLocalEngine}
        onOpenMoreServices={() => {
          setWizardOpen(false);
          setFocusCloud(false);
          setOpenMoreServices(true);
          setSettingsOpen(true);
        }}
      />
    </main>
  );
}

export default App;
