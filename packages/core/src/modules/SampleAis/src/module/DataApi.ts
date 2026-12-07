import type { ISampleAisModule } from './interface.js';

export class SampleAisDataApi implements ISampleAisModule {
  async getHello() {
    return {
      success: true,
      message: 'Hello from Sample AIS (CitrineOS core module)',
    };
  }
}
