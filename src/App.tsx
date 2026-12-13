/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState, useEffect, useCallback } from 'react';
import { useRouter } from './router';
import {
  MODULES,
  AM_MODULES,
  DIGITAL_MODULES,
  SignalModule,
  findModuleByPathOrId,
  findAMModuleByPathOrId,
  findDigitalModuleByPathOrId,
} from './data/modules';
import { NavigationRail } from './components/NavigationRail';
import { WorkspaceHeader } from './components/WorkspaceHeader';
import { FeaturedWorkspace } from './components/FeaturedWorkspace';
import { ModuleExplorer } from './components/ModuleExplorer';
import { SettingsModal } from './components/SettingsModal';

// Signals & Random Processes Modules:
import Module1_Convolution from './modules/Module1_Convolution.jsx';
import Module2_Fourier from './modules/Module2_Fourier.jsx';
import Module3_RandomProcess from './modules/Module3_RandomProcess.jsx';
import Module4_SignalExplorer from './modules/Module4_SignalExplorer.jsx';
import Module5_Correlation from './modules/Module5_Correlation.jsx';
import Module6_EulerSignals from './modules/Module6_EulerSignals.jsx';
import Module7_Probability from './modules/Module7_Probability.jsx';

// Modulation/Demodulation Modules (2.1 – 2.7):
import {
  Module2_1_CAM,
  Module2_2_DSBSC,
  Module2_3_SSB,
  Module2_4_VSB,
  Module2_5_FM,
  Module2_6_AM_PM,
  Module2_7_AudioComparison,
} from './modules/am';

// Digital Modulation & Signal Conversion Modules (3.1 – 3.8):
import {
  Module3_1_Sampling,
  Module3_2_PulseModulation,
  Module3_3_QuantizationPCM,
  Module3_4_LineCoding,
  Module3_5_IQConstellation,
  Module3_6_BinaryPassband,
  Module3_7_MaryPassband,
  Module3_8_QpskQam,
} from './modules/digital';

export default function App() {
  const { currentPath, navigate } = useRouter();
  const [activeSection, setActiveSection] = useState<'workspace' | 'modules' | 'module-view' | 'am-view' | 'digital-view'>('workspace');
  const [activeChapter, setActiveChapter] = useState<'signals' | 'am' | 'digital'>('signals');
  const [currentModuleNumber, setCurrentModuleNumber] = useState<number>(1); // Default to Module 1 Convolution
  const [currentAmId, setCurrentAmId] = useState<string>('cam'); // Default to CAM
  const [currentDigitalId, setCurrentDigitalId] = useState<string>('sampling'); // Default to 3.1 Sampling
  const [isSidebarCollapsed, setIsSidebarCollapsed] = useState<boolean>(false);
  const [isSettingsOpen, setIsSettingsOpen] = useState<boolean>(false);
  const [showSubtleGrid, setShowSubtleGrid] = useState<boolean>(false);
  const [selectedHubModuleId, setSelectedHubModuleId] = useState<string>('convolution');

  // Sync route path to activeSection, chapter, and active module/sub-topic
  useEffect(() => {
    if (currentPath === '/') {
      setActiveSection('workspace');
      setSelectedHubModuleId(MODULES[0].id);
      setCurrentModuleNumber(MODULES[0].moduleNumber);
      setActiveChapter('signals');
    } else {
      // Check if it matches a Digital Modulation sub-lab (3.1 – 3.6)
      const digitalFound = findDigitalModuleByPathOrId(currentPath);
      if (digitalFound) {
        setCurrentDigitalId(digitalFound.id);
        setActiveChapter('digital');
        setActiveSection('digital-view');
        return;
      }

      // Check if it matches an AM Sub-topic
      const amFound = findAMModuleByPathOrId(currentPath);
      if (amFound) {
        setCurrentAmId(amFound.id);
        setActiveChapter('am');
        setActiveSection('am-view');
        return;
      }

      // Check if it matches a Signals module
      const found = findModuleByPathOrId(currentPath);
      if (found) {
        setCurrentModuleNumber(found.moduleNumber);
        setSelectedHubModuleId(found.id);
        setActiveChapter('signals');
        setActiveSection('module-view');
        return;
      }
    }
  }, [currentPath]);

  // Jump directly to a module by number (1 to 7)
  const handleSelectModuleNumber = useCallback(
    (num: number) => {
      const target = MODULES.find((m) => m.moduleNumber === num);
      if (target) {
        setCurrentModuleNumber(num);
        setSelectedHubModuleId(target.id);
        setActiveChapter('signals');
        setActiveSection('module-view');
        navigate(target.path);
        window.scrollTo({ top: 0, behavior: 'smooth' });
      }
    },
    [navigate]
  );

  // Jump directly to a Modulation/Demodulation sub-topic by id (cam, dsb-sc, ssb, vsb, fm, am-pm, audio-comparison)
  const handleSelectAmSubTopic = useCallback(
    (subTopicId: string) => {
      const target = AM_MODULES.find((m) => m.id === subTopicId);
      if (target) {
        setCurrentAmId(target.id);
        setActiveChapter('am');
        setActiveSection('am-view');
        navigate(target.path);
        window.scrollTo({ top: 0, behavior: 'smooth' });
      }
    },
    [navigate]
  );

  // Jump directly to a Digital Modulation sub-lab by id (sampling .. binary-passband)
  const handleSelectDigitalSubTopic = useCallback(
    (subTopicId: string) => {
      const target = DIGITAL_MODULES.find((m) => m.id === subTopicId);
      if (target) {
        setCurrentDigitalId(target.id);
        setActiveChapter('digital');
        setActiveSection('digital-view');
        navigate(target.path);
        window.scrollTo({ top: 0, behavior: 'smooth' });
      }
    },
    [navigate]
  );

  // Switch between Signals, Modulation/Demodulation, and Digital Modulation
  const handleSelectChapter = useCallback(
    (chapter: 'signals' | 'am' | 'digital') => {
      setActiveChapter(chapter);
      if (chapter === 'am') {
        const target = AM_MODULES.find((m) => m.id === currentAmId) || AM_MODULES[0];
        handleSelectAmSubTopic(target.id);
      } else if (chapter === 'digital') {
        const target =
          DIGITAL_MODULES.find((m) => m.id === currentDigitalId) || DIGITAL_MODULES[0];
        handleSelectDigitalSubTopic(target.id);
      } else {
        const target = MODULES.find((m) => m.moduleNumber === currentModuleNumber) || MODULES[0];
        handleSelectModuleNumber(target.moduleNumber);
      }
    },
    [
      currentAmId,
      currentDigitalId,
      currentModuleNumber,
      handleSelectAmSubTopic,
      handleSelectDigitalSubTopic,
      handleSelectModuleNumber,
    ]
  );

  // Return to workspace hub
  const handleNavigateHome = useCallback(() => {
    setActiveSection('workspace');
    setSelectedHubModuleId(MODULES[0].id);
    setCurrentModuleNumber(MODULES[0].moduleNumber);
    setActiveChapter('signals');
    navigate('/');
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }, [navigate]);

  // Global keyboard shortcuts
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement;
      if (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.isContentEditable) {
        return;
      }

      if (e.key >= '1' && e.key <= '8' && !e.ctrlKey && !e.metaKey && !e.altKey) {
        const num = parseInt(e.key, 10);
        if (activeChapter === 'am') {
          if (num >= 1 && num <= AM_MODULES.length) {
            e.preventDefault();
            handleSelectAmSubTopic(AM_MODULES[num - 1].id);
          }
        } else if (activeChapter === 'digital') {
          if (num >= 1 && num <= DIGITAL_MODULES.length) {
            e.preventDefault();
            handleSelectDigitalSubTopic(DIGITAL_MODULES[num - 1].id);
          }
        } else if (num <= 7) {
          e.preventDefault();
          handleSelectModuleNumber(num);
        }
      } else if (e.key === '[' || (e.altKey && e.key === 'ArrowLeft')) {
        e.preventDefault();
        if (activeChapter === 'am') {
          const idx = AM_MODULES.findIndex((m) => m.id === currentAmId);
          const prev = idx > 0 ? AM_MODULES[idx - 1] : AM_MODULES[AM_MODULES.length - 1];
          handleSelectAmSubTopic(prev.id);
        } else if (activeChapter === 'digital') {
          const idx = DIGITAL_MODULES.findIndex((m) => m.id === currentDigitalId);
          const prev =
            idx > 0 ? DIGITAL_MODULES[idx - 1] : DIGITAL_MODULES[DIGITAL_MODULES.length - 1];
          handleSelectDigitalSubTopic(prev.id);
        } else {
          const prev = currentModuleNumber > 1 ? currentModuleNumber - 1 : 7;
          handleSelectModuleNumber(prev);
        }
      } else if (e.key === ']' || (e.altKey && e.key === 'ArrowRight')) {
        e.preventDefault();
        if (activeChapter === 'am') {
          const idx = AM_MODULES.findIndex((m) => m.id === currentAmId);
          const next = idx < AM_MODULES.length - 1 ? AM_MODULES[idx + 1] : AM_MODULES[0];
          handleSelectAmSubTopic(next.id);
        } else if (activeChapter === 'digital') {
          const idx = DIGITAL_MODULES.findIndex((m) => m.id === currentDigitalId);
          const next =
            idx < DIGITAL_MODULES.length - 1 ? DIGITAL_MODULES[idx + 1] : DIGITAL_MODULES[0];
          handleSelectDigitalSubTopic(next.id);
        } else {
          const next = currentModuleNumber < 7 ? currentModuleNumber + 1 : 1;
          handleSelectModuleNumber(next);
        }
      } else if ((e.ctrlKey || e.metaKey) && (e.key === 'b' || e.key === 'B')) {
        e.preventDefault();
        setIsSidebarCollapsed((prev) => !prev);
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [
    activeChapter,
    currentAmId,
    currentDigitalId,
    currentModuleNumber,
    handleSelectAmSubTopic,
    handleSelectDigitalSubTopic,
    handleSelectModuleNumber,
  ]);

  const handleBrowseModules = () => {
    setActiveSection('modules');
    document.getElementById('module-explorer')?.scrollIntoView({ behavior: 'smooth' });
  };

  // Shared cross-chapter path/ID navigation helper
  const handleCrossChapterNavigate = useCallback(
    (pathOrId: string) => {
      const dig = findDigitalModuleByPathOrId(pathOrId);
      if (dig) {
        handleSelectDigitalSubTopic(dig.id);
        return;
      }
      const am = findAMModuleByPathOrId(pathOrId);
      if (am) {
        handleSelectAmSubTopic(am.id);
        return;
      }
      const sig = findModuleByPathOrId(pathOrId);
      if (sig) {
        handleSelectModuleNumber(sig.moduleNumber);
        return;
      }
      navigate(pathOrId);
    },
    [handleSelectAmSubTopic, handleSelectDigitalSubTopic, handleSelectModuleNumber, navigate]
  );

  // Render the active module component slot for Signals & Random Processes
  const renderActiveModuleSlot = () => {
    const commonProps = {
      onNavigateHome: handleNavigateHome,
      onNavigateModule: (pathOrNum: string | number) => {
        if (typeof pathOrNum === 'number') {
          handleSelectModuleNumber(pathOrNum);
        } else {
          handleCrossChapterNavigate(pathOrNum);
        }
      },
      isInstructorMode: true,
    };

    switch (currentModuleNumber) {
      case 1:
        return <Module1_Convolution {...commonProps} />;
      case 2:
        return <Module2_Fourier {...commonProps} />;
      case 3:
        return <Module3_RandomProcess {...commonProps} />;
      case 4:
        return <Module4_SignalExplorer {...commonProps} />;
      case 5:
        return <Module5_Correlation {...commonProps} />;
      case 6:
        return <Module6_EulerSignals {...commonProps} />;
      case 7:
        return <Module7_Probability {...commonProps} />;
      default:
        return <Module1_Convolution {...commonProps} />;
    }
  };

  // Render the active view for Modulation/Demodulation (2.1 to 2.7)
  const renderActiveAmSlot = () => {
    switch (currentAmId) {
      case 'cam':
      case '2.1':
      case '01':
        return (
          <Module2_1_CAM
            onNavigateHome={handleNavigateHome}
            onNavigateModule={handleCrossChapterNavigate}
          />
        );
      case 'dsb-sc':
      case '2.2':
      case '02':
        return (
          <Module2_2_DSBSC
            onNavigateHome={handleNavigateHome}
            onNavigateModule={handleCrossChapterNavigate}
          />
        );
      case 'ssb':
      case '2.3':
      case '03':
        return (
          <Module2_3_SSB
            onNavigateHome={handleNavigateHome}
            onNavigateModule={handleCrossChapterNavigate}
          />
        );
      case 'vsb':
      case '2.4':
      case '04':
        return (
          <Module2_4_VSB
            onNavigateHome={handleNavigateHome}
            onNavigateModule={handleCrossChapterNavigate}
          />
        );
      case 'fm':
      case '2.5':
      case '05':
        return (
          <Module2_5_FM
            onNavigateHome={handleNavigateHome}
            onNavigateModule={handleCrossChapterNavigate}
          />
        );
      case 'am-pm':
      case 'pm':
      case '2.6':
      case '06':
        return (
          <Module2_6_AM_PM
            onNavigateHome={handleNavigateHome}
            onNavigateModule={handleCrossChapterNavigate}
          />
        );
      case 'audio-comparison':
      case '2.7':
      case '07':
        return (
          <Module2_7_AudioComparison
            onNavigateHome={handleNavigateHome}
            onNavigateModule={handleCrossChapterNavigate}
          />
        );
      default:
        return (
          <Module2_1_CAM
            onNavigateHome={handleNavigateHome}
            onNavigateModule={handleCrossChapterNavigate}
          />
        );
    }
  };

  // Render the active view for Digital Modulation & Signal Conversion (3.1 to 3.6)
  const renderActiveDigitalSlot = () => {
    switch (currentDigitalId) {
      case 'sampling':
      case '3.1':
      case '01':
        return (
          <Module3_1_Sampling
            onNavigateHome={handleNavigateHome}
            onNavigateModule={handleCrossChapterNavigate}
          />
        );
      case 'analog-pulse':
      case '3.2':
      case '02':
        return (
          <Module3_2_PulseModulation
            onNavigateHome={handleNavigateHome}
            onNavigateModule={handleCrossChapterNavigate}
          />
        );
      case 'quantization-pcm':
      case '3.3':
      case '03':
        return (
          <Module3_3_QuantizationPCM
            onNavigateHome={handleNavigateHome}
            onNavigateModule={handleCrossChapterNavigate}
          />
        );
      case 'line-coding':
      case '3.4':
      case '04':
        return (
          <Module3_4_LineCoding
            onNavigateHome={handleNavigateHome}
            onNavigateModule={handleCrossChapterNavigate}
          />
        );
      case 'iq-constellation':
      case '3.5':
      case '05':
        return (
          <Module3_5_IQConstellation
            onNavigateHome={handleNavigateHome}
            onNavigateModule={handleCrossChapterNavigate}
          />
        );
      case 'binary-passband':
      case '3.6':
      case '06':
        return (
          <Module3_6_BinaryPassband
            onNavigateHome={handleNavigateHome}
            onNavigateModule={handleCrossChapterNavigate}
          />
        );
      case 'm-ary-passband':
      case '3.7':
      case '07':
        return (
          <Module3_7_MaryPassband
            onNavigateHome={handleNavigateHome}
            onNavigateModule={handleCrossChapterNavigate}
          />
        );
      case 'qpsk-qam':
      case '3.8':
      case '08':
        return (
          <Module3_8_QpskQam
            onNavigateHome={handleNavigateHome}
            onNavigateModule={handleCrossChapterNavigate}
          />
        );
      default:
        return (
          <Module3_1_Sampling
            onNavigateHome={handleNavigateHome}
            onNavigateModule={handleCrossChapterNavigate}
          />
        );
    }
  };

  return (
    <div
      className={`min-h-screen bg-white dark:bg-[#121110] text-[#1A1917] flex flex-col md:flex-row ${
        showSubtleGrid ? 'bg-[radial-gradient(#E6E4DD_1px,transparent_1px)] [background-size:24px_24px]' : ''
      }`}
    >
      {/* 1. Collapsible Sidebar Navigation Rail */}
      <NavigationRail
        currentSection={activeSection}
        activeChapter={activeChapter}
        isWorkspaceHub={
          activeSection !== 'module-view' &&
          activeSection !== 'am-view' &&
          activeSection !== 'digital-view'
        }
        currentModuleNumber={currentModuleNumber}
        currentAmId={currentAmId}
        currentDigitalId={currentDigitalId}
        isCollapsed={isSidebarCollapsed}
        onToggleCollapse={() => setIsSidebarCollapsed((prev) => !prev)}
        onSelectChapter={handleSelectChapter}
        onSelectModule={handleSelectModuleNumber}
        onSelectAmSubTopic={handleSelectAmSubTopic}
        onSelectDigitalSubTopic={handleSelectDigitalSubTopic}
        onOpenSettings={() => setIsSettingsOpen(true)}
        onNavigateHome={handleNavigateHome}
      />

      {/* 2. Main Content Area */}
      <div className="flex-1 min-w-0 flex flex-col">
        <main className="flex-1 w-full max-w-6xl mx-auto px-4 sm:px-6 lg:px-8 py-4 sm:py-6">
          {activeSection === 'digital-view' ? (
            /* Dedicated Digital Modulation & Signal Conversion Workspace */
            <div className="animate-in fade-in duration-100">
              {renderActiveDigitalSlot()}
            </div>
          ) : activeSection === 'am-view' ? (
            /* Dedicated Modulation/Demodulation Workspace */
            <div className="animate-in fade-in duration-100">
              {renderActiveAmSlot()}
            </div>
          ) : activeSection === 'module-view' ? (
            /* Dedicated Signals Module Slot Workspace */
            <div className="animate-in fade-in duration-100">
              {renderActiveModuleSlot()}
            </div>
          ) : (
            /* Primary Signal Lab Workspace Hub */
            <div className="flex flex-col">
              <WorkspaceHeader />

              <FeaturedWorkspace
                onOpenSignalExplorer={() => {
                  const mod = findModuleByPathOrId('signals');
                  if (mod) handleSelectModuleNumber(mod.moduleNumber);
                }}
                onBrowseModules={handleBrowseModules}
              />

              <ModuleExplorer
                modules={MODULES}
                selectedModuleId={selectedHubModuleId}
                onSelectModule={(mod: SignalModule) => setSelectedHubModuleId(mod.id)}
                onOpenWorkspace={handleCrossChapterNavigate}
              />
            </div>
          )}
        </main>

        {/* Compact Minimal Global Footer */}
        <footer className="border-t border-[#E6E4DD]/80 bg-[#FAF9F6] py-2 px-4 sm:px-6 lg:px-8 mt-4 text-[11px] text-[#8C8983]">
          <div className="max-w-6xl mx-auto flex items-center justify-between font-mono">
            <div className="flex items-center gap-1.5">
              <span className="font-semibold text-[#1A1917]">SIGNAL LAB</span>
              <span className="text-[#D1CFCE]">·</span>
              <span>Communication Systems Simulator</span>
            </div>
            <div className="text-[10px] text-[#A8A69E]">
              Hotkeys: [1]–[7]
            </div>
          </div>
        </footer>
      </div>

      {/* Preferences & Settings Modal */}
      <SettingsModal
        isOpen={isSettingsOpen}
        onClose={() => setIsSettingsOpen(false)}
        showSubtleGrid={showSubtleGrid}
        onToggleGrid={() => setShowSubtleGrid(!showSubtleGrid)}
      />
    </div>
  );
}
