import { AbilityConstant, UIAbility, Want } from '@kit.AbilityKit';
import { hilog } from '@kit.PerformanceAnalysisKit';
import { window } from '@kit.ArkUI';
import markCore from 'libmark_core_napi.so';

const DOMAIN = 0x0000;

export default class EntryAbility extends UIAbility {
  onCreate(want: Want, launchParam: AbilityConstant.LaunchParam): void {
    hilog.info(DOMAIN, 'MarkTextPro', 'EntryAbility onCreate');
    try {
      markCore.initCore(this.context.filesDir);
    } catch (err) {
      hilog.error(DOMAIN, 'MarkTextPro', 'Failed to initialize mark-core NAPI: %{public}s', String(err));
    }
  }

  onWindowStageCreate(windowStage: window.WindowStage): void {
    windowStage.loadContent('pages/Index', (err) => {
      if (err.code) {
        hilog.error(DOMAIN, 'MarkTextPro', 'Failed to load Index page: %{public}s', JSON.stringify(err));
      }
    });
  }
}
