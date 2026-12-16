import {
  BadRequestException,
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  Patch,
  Post,
  Query,
  UseGuards,
} from '@nestjs/common';
import { AdminSessionGuard } from '../admin-auth/admin-session';
import { BotStore } from '../bot/bot-store';
import { LocalWebUiGuard } from '../web-ui/local-web-ui.guard';
import { WxLoginService } from '../wx/login/wx-login.service';
import { WorkspaceAnalytics } from './workspace-analytics';
import { WorkspaceInbox } from './workspace-inbox';
import { WorkspaceStore } from './workspace-store';
import { TaskReminders } from './task-reminders';

function field(body: unknown, name: string): unknown {
  if (
    !body ||
    typeof body !== 'object' ||
    Array.isArray(body) ||
    !Object.hasOwn(body, name) ||
    Object.keys(body).length !== 1
  ) {
    throw new BadRequestException(`Expected only ${name}.`);
  }
  return (body as Record<string, unknown>)[name];
}

@Controller('api/admin/workbench/:accountId')
@UseGuards(LocalWebUiGuard, AdminSessionGuard)
export class WorkspaceController {
  constructor(
    private readonly db: WorkspaceStore,
    private readonly wx: WxLoginService,
    private readonly analytics: WorkspaceAnalytics,
    private readonly bot: BotStore,
    private readonly inbox: WorkspaceInbox,
    private readonly reminders: TaskReminders,
  ) {}

  @Get()
  async read(@Param('accountId') id: string) {
    await this.wx.accountForWorkspace(id);
    return this.db.read(id);
  }

  @Patch('note')
  async saveNote(@Param('accountId') id: string, @Body() body: unknown) {
    const note = field(body, 'note');
    if (typeof note !== 'string' || note.length > 500)
      throw new BadRequestException('Note must be at most 500 characters.');
    await this.wx.accountForWorkspace(id);
    return this.db.saveNote(id, note.trim());
  }

  @Post('tasks')
  async createTask(@Param('accountId') id: string, @Body() body: unknown) {
    const scheduled =
      body &&
      typeof body === 'object' &&
      !Array.isArray(body) &&
      'reminder' in body &&
      'title' in body &&
      Object.keys(body).length === 2
        ? body
        : undefined;
    const title = scheduled ? scheduled.title : field(body, 'title');
    if (typeof title !== 'string' || !title.trim() || title.length > 120)
      throw new BadRequestException('Task title must be 1–120 characters.');
    const account = await this.wx.accountForWorkspace(id);
    if (scheduled) {
      if (!account.authenticated)
        throw new BadRequestException({ code: 'task_offline' });
      return this.reminders.fromWeb(id, title.trim(), scheduled.reminder);
    }
    return this.db.createTask(id, title.trim());
  }

  @Patch('tasks/:taskId')
  async updateTask(
    @Param('accountId') id: string,
    @Param('taskId') taskId: string,
    @Body() body: unknown,
  ) {
    const completed = field(body, 'completed');
    if (typeof completed !== 'boolean')
      throw new BadRequestException('Completed must be boolean.');
    await this.wx.accountForWorkspace(id);
    return this.db.setTask(id, taskId, completed);
  }

  @Delete('tasks/:taskId')
  @HttpCode(HttpStatus.NO_CONTENT)
  async deleteTask(
    @Param('accountId') id: string,
    @Param('taskId') taskId: string,
  ) {
    await this.wx.accountForWorkspace(id);
    this.db.deleteTask(id, taskId);
  }

  @Get('analytics')
  async stats(@Param('accountId') id: string, @Query('days') days = '7') {
    if (days !== '7' && days !== '30')
      throw new BadRequestException('Days must be 7 or 30.');
    await this.wx.accountForWorkspace(id);
    return this.analytics.read(id, days === '7' ? 7 : 30);
  }

  @Get('inbox')
  async recentIncoming(
    @Param('accountId') id: string,
    @Query('after') after?: string,
  ) {
    await this.wx.accountForWorkspace(id);
    return this.inbox.read(id, after);
  }

  @Delete()
  @HttpCode(HttpStatus.NO_CONTENT)
  async remove(@Param('accountId') id: string, @Body() body: unknown) {
    if (field(body, 'confirmAccountId') !== id)
      throw new BadRequestException('Confirm the exact account ID.');
    await this.wx.removeWorkspaceAccount(id);
    this.db.removeAccount(id);
    this.bot.removeAccount(id);
  }
}
