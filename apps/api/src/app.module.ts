import { Module } from '@nestjs/common';
import { APP_GUARD } from '@nestjs/core';
import { GlobalRateLimitGuard } from './common/rate-limit';
import { AccountModule } from './account/account.module';
import { AuthModule } from './auth/auth.module';
import { DbModule } from './db/db.module';
import { GamesController } from './games/games.controller';
import { HealthController } from './health/health.controller';
import { MetaController } from './health/meta.controller';
import { FriendsModule } from './friends/friends.module';
import { MatchesModule } from './matches/matches.module';
import { RankingsModule } from './rankings/rankings.module';
import { RoomsModule } from './rooms/rooms.module';
import { WordsModule } from './words/words.module';
import { WordsProgressModule } from './words-progress/words-progress.module';
import { PrefsModule } from './prefs/prefs.module';
import { PushModule } from './push/push.module';

// Um módulo por domínio entra aqui.
@Module({
  imports: [
    DbModule,
    AuthModule,
    AccountModule,
    MatchesModule,
    FriendsModule,
    RankingsModule,
    RoomsModule,
    WordsModule,
    WordsProgressModule,
    PrefsModule,
    PushModule,
  ],
  controllers: [HealthController, MetaController, GamesController],
  providers: [{ provide: APP_GUARD, useClass: GlobalRateLimitGuard }],
})
export class AppModule {}
