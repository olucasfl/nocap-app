import { Module } from '@nestjs/common';
import { PushController, PushCronController } from './push.controller';
import { PushService } from './push.service';

@Module({
  controllers: [PushController, PushCronController],
  providers: [PushService],
  exports: [PushService],
})
export class PushModule {}
