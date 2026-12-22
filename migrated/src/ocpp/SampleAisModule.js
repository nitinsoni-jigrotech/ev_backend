export class SampleAisModule {
  constructor(dataApi = null) {
    this.dataApi = dataApi;
  }

  async getHello() {
    if (this.dataApi && typeof this.dataApi.getHello === 'function') {
      return this.dataApi.getHello();
    }
    return 'Hello from SampleAisModule!';
  }
}
