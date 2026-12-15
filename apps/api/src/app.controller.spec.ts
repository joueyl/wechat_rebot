import { Test } from '@nestjs/testing';
import { AppController } from './app.controller';
import { AppService } from './app.service';

it('keeps the original greeting', async () => {
  const module = await Test.createTestingModule({
    controllers: [AppController],
    providers: [AppService],
  }).compile();
  try {
    expect(module.get(AppController).getHello()).toBe('Hello World!');
  } finally {
    await module.close();
  }
});
