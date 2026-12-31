import { webview } from '@kit.ArkWeb';
import markCore from 'libmark_core_napi.so';

class OhosMarkCoreProxy {
  initCore(configDir?: string): string {
    return markCore.initCore(configDir);
  }

  dispatchJson(method: string, paramsJson: string): string {
    return markCore.dispatchJson(method, paramsJson);
  }
}

@Entry
@Component
struct Index {
  private controller: webview.WebviewController = new webview.WebviewController();
  private bridgeProxy: OhosMarkCoreProxy = new OhosMarkCoreProxy();

  build() {
    Column() {
      Web({
        src: $rawfile('frontend/index.html'),
        controller: this.controller
      })
        .width('100%')
        .height('100%')
        .backgroundColor('#FFFFFF')
        .domStorageAccess(true)
        .fileAccess(true)
        .javaScriptAccess(true)
        .javaScriptProxy({
          object: this.bridgeProxy,
          name: '__ohosMarkCore',
          methodList: ['initCore', 'dispatchJson'],
          controller: this.controller
        })
    }
    .width('100%')
    .height('100%')
  }
}
