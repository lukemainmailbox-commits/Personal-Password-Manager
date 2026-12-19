import { useCallback, useEffect, useReducer, useRef, useState } from 'react';
import { Landing } from './components/Landing';
import { CreateVault, type CreateVaultResult } from './components/CreateVault';
import { UnlockVault, type UnlockVaultResult } from './components/UnlockVault';
import { UpdateBanner } from './components/UpdateBanner';
import { VaultWorkspace } from './components/VaultWorkspace';
import { createEmptyVault } from './crypto/envelope';
import {
  DEFAULT_PBKDF2_ITERATIONS,
  encryptVault,
  isWebCryptoAvailable,
} from './crypto/vaultCrypto';
import { initialVaultState, vaultReducer } from './state/vaultReducer';
import {
  generateTimestampVaultFileName,
  openVaultFileWithPicker,
  saveVaultContent,
  supportsFileSystemAccess,
  type OpenedVaultFile,
} from './storage/fileAdapter';
import { DEFAULT_AUTO_LOCK_MS, useAutoLock } from './hooks/useAutoLock';
import { useClipboard } from './hooks/useClipboard';
import { usePwaUpdate, type RegisterSwFn } from './hooks/usePwaUpdate';
import { useUnsavedChangesGuard } from './hooks/useUnsavedChangesGuard';
import { registerExtensionTabBridge } from './extension/tabBridge';

type LockedScreen = 'landing' | 'create' | 'unlock';

export interface AppProps {
  pbkdf2Iterations?: number;
  autoLockTimeoutMs?: number;
  isCryptoSupported?: boolean;
  registerSw?: RegisterSwFn;
  registerTabBridge?: () => () => void;
}

export function App({
  pbkdf2Iterations = DEFAULT_PBKDF2_ITERATIONS,
  autoLockTimeoutMs = DEFAULT_AUTO_LOCK_MS,
  isCryptoSupported = isWebCryptoAvailable(),
  registerSw,
  registerTabBridge = registerExtensionTabBridge,
}: AppProps) {
  const [state, dispatch] = useReducer(vaultReducer, initialVaultState);
  const [screen, setScreen] = useState<LockedScreen>('landing');
  const [pendingOpenFile, setPendingOpenFile] = useState<OpenedVaultFile | null>(null);
  const [isCreating, setIsCreating] = useState(false);
  const [createError, setCreateError] = useState<string | null>(null);
  const [isSaving, setIsSaving] = useState(false);
  const [saveStatus, setSaveStatus] = useState<string | null>(null);
  const statusTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const { copy, cancelPendingClear } = useClipboard();
  const { updateAvailable, offlineStatus, applyUpdate, dismissUpdate } =
    usePwaUpdate(registerSw);

  useEffect(() => registerTabBridge(), [registerTabBridge]);

  const clearSaveStatus = useCallback(() => {
    if (statusTimerRef.current !== null) {
      clearTimeout(statusTimerRef.current);
      statusTimerRef.current = null;
    }
    setSaveStatus(null);
  }, []);

  const showTemporaryStatus = useCallback(
    (message: string) => {
      clearSaveStatus();
      setSaveStatus(message);
      statusTimerRef.current = setTimeout(() => {
        statusTimerRef.current = null;
        setSaveStatus(null);
      }, 2500);
    },
    [clearSaveStatus],
  );

  useEffect(() => {
    return () => {
      if (statusTimerRef.current !== null) {
        clearTimeout(statusTimerRef.current);
      }
    };
  }, []);

  const handleLock = useCallback(() => {
    cancelPendingClear();
    dispatch({ type: 'LOCK_VAULT' });
    setPendingOpenFile(null);
    clearSaveStatus();
    setScreen('landing');
  }, [cancelPendingClear, clearSaveStatus]);

  useAutoLock({
    enabled: state.status === 'unlocked',
    timeoutMs: autoLockTimeoutMs,
    onLock: handleLock,
  });

  useUnsavedChangesGuard(state.status === 'unlocked' && state.isDirty);

  const handleOpenFromLanding = async () => {
    if (!isCryptoSupported) return;
    if (supportsFileSystemAccess()) {
      try {
        const opened = await openVaultFileWithPicker();
        if (!opened) return;
        setPendingOpenFile(opened);
        setScreen('unlock');
      } catch {
        setPendingOpenFile(null);
        setScreen('unlock');
      }
      return;
    }
    setPendingOpenFile(null);
    setScreen('unlock');
  };

  const handleSelectFileInUnlock = async (): Promise<OpenedVaultFile | null> => {
    if (supportsFileSystemAccess()) {
      return openVaultFileWithPicker();
    }
    return null;
  };

  const handleVaultCreated = async ({ vaultName, seedPhrase }: CreateVaultResult) => {
    setIsCreating(true);
    setCreateError(null);
    try {
      const payload = createEmptyVault(vaultName);
      const envelope = await encryptVault(payload, seedPhrase, {
        iterations: pbkdf2Iterations,
      });
      const serialized = JSON.stringify(envelope, null, 2);
      const initialFileName = generateTimestampVaultFileName();
      const savedRef = await saveVaultContent(serialized, initialFileName, null);
      if (!savedRef) {
        return;
      }
      dispatch({
        type: 'UNLOCK_VAULT',
        vault: payload,
        seedPhrase,
        fileRef: savedRef,
      });
      showTemporaryStatus('Vault created');
    } catch (error) {
      setCreateError(
        error instanceof Error ? error.message : 'Failed to create and save vault file.',
      );
    } finally {
      setIsCreating(false);
    }
  };

  const handleUnlocked = ({ vault, seedPhrase, fileRef }: UnlockVaultResult) => {
    setPendingOpenFile(null);
    dispatch({
      type: 'UNLOCK_VAULT',
      vault,
      seedPhrase,
      fileRef,
    });
  };

  const handleSaveVault = async () => {
    if (!state.vault || !state.seedPhrase || isSaving) return;
    setIsSaving(true);
    clearSaveStatus();
    try {
      const envelope = await encryptVault(state.vault, state.seedPhrase, {
        iterations: pbkdf2Iterations,
      });
      const serialized = JSON.stringify(envelope, null, 2);
      const targetName = generateTimestampVaultFileName(
        Date.now(),
        state.fileRef?.fileName,
      );
      const savedRef = await saveVaultContent(
        serialized,
        targetName,
        null,
        undefined,
        state.fileRef?.handle ?? null,
      );
      if (!savedRef) return;
      dispatch({ type: 'MARK_SAVED', fileRef: savedRef });
      showTemporaryStatus(
        savedRef.handle
          ? `Saved as ${savedRef.fileName}`
          : `Downloaded ${savedRef.fileName}`,
      );
    } finally {
      setIsSaving(false);
    }
  };

  const canReloadNow = state.status !== 'unlocked' || !state.isDirty;

  const renderActiveScreen = () => {
    if (state.status === 'unlocked' && state.vault) {
      return (
        <VaultWorkspace
          vault={state.vault}
          fileName={state.fileRef?.fileName ?? state.vault.vaultName}
          selectedEntryId={state.selectedEntryId}
          isDirty={state.isDirty}
          isSaving={isSaving}
          saveStatusMessage={saveStatus}
          onSelectEntry={(id) => dispatch({ type: 'SELECT_ENTRY', id })}
          onAddEntry={(entry) => dispatch({ type: 'ADD_ENTRY', entry })}
          onUpdateEntry={(id, entry) => dispatch({ type: 'UPDATE_ENTRY', id, entry })}
          onDeleteEntry={(id) => dispatch({ type: 'DELETE_ENTRY', id })}
          onSave={handleSaveVault}
          onLock={handleLock}
          onCopyValue={(value, isSecret) => copy(value, isSecret)}
        />
      );
    }

    if (isCryptoSupported && screen === 'create') {
      return (
        <CreateVault
          isSubmitting={isCreating}
          errorMessage={createError}
          onVaultCreated={handleVaultCreated}
          onCancel={() => {
            setCreateError(null);
            setScreen('landing');
          }}
        />
      );
    }

    if (isCryptoSupported && screen === 'unlock') {
      return (
        <UnlockVault
          initialFile={pendingOpenFile}
          onSelectFile={supportsFileSystemAccess() ? handleSelectFileInUnlock : undefined}
          onUnlocked={handleUnlocked}
          onCancel={() => {
            setPendingOpenFile(null);
            setScreen('landing');
          }}
        />
      );
    }

    return (
      <Landing
        isCryptoSupported={isCryptoSupported}
        offlineStatus={offlineStatus}
        onCreate={() => {
          if (!isCryptoSupported) return;
          setCreateError(null);
          setScreen('create');
        }}
        onOpen={handleOpenFromLanding}
      />
    );
  };

  return (
    <>
      {updateAvailable && (
        <UpdateBanner
          canReloadNow={canReloadNow}
          onReload={applyUpdate}
          onDismiss={dismissUpdate}
        />
      )}
      {renderActiveScreen()}
    </>
  );
}
