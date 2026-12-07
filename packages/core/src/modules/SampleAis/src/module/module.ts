import { SampleAisDataApi } from './DataApi.js';

export class SampleAisModule {
  public dataApi: SampleAisDataApi;

  constructor() {
    this.dataApi = new SampleAisDataApi();
  }

  async getHello() {
    return this.dataApi.getHello();
  }
}
