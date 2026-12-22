import {
  Body,
  Controller,
  Get,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
} from '@nestjs/common';
import { Audited } from '../audit/audited.decorator.js';
import type { AuthUser } from '../common/auth-user.js';
import { CurrentUser } from '../common/current-user.decorator.js';
import { Roles } from '../common/roles.decorator.js';
import { CreateStaffUserDto } from './dto/create-staff-user.dto.js';
import { SetUserActiveDto } from './dto/set-user-active.dto.js';
import { UpdateUserRoleDto } from './dto/update-user-role.dto.js';
import { UsersService } from './users.service.js';

@Controller('users')
@Roles('super_admin')
export class UsersController {
  constructor(private readonly users: UsersService) {}

  @Get()
  listStaff() {
    return this.users.listStaff();
  }

  @Get('roles')
  staffRoles() {
    return this.users.staffRoles();
  }

  @Post()
  @Audited('user', 'created')
  createStaff(@Body() dto: CreateStaffUserDto) {
    return this.users.createStaff(dto);
  }

  @Patch(':id/role')
  @Audited('user', 'role_changed')
  updateRole(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdateUserRoleDto,
    @CurrentUser() actor: AuthUser,
  ) {
    return this.users.updateRole(id, dto.roleId, actor);
  }

  @Patch(':id/active')
  @Audited('user', 'active_changed')
  setActive(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: SetUserActiveDto,
    @CurrentUser() actor: AuthUser,
  ) {
    return this.users.setActive(id, dto.active, actor);
  }
}
