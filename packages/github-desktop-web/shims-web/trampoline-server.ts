export class TrampolineServer {
  public registerCommandHandler() {}
  public async getPort(): Promise<number | null> {
    return null
  }
}

export const trampolineServer = new TrampolineServer()
