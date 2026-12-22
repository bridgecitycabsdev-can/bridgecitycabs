import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { Prisma } from '@prisma/client';
import argon2 from 'argon2';
import type { AuthUser } from '../common/auth-user.js';
import { STAFF_ROLES } from '../common/staff-roles.js';
import { PrismaService } from '../prisma/prisma.service.js';
import type { CreateStaffUserDto } from './dto/create-staff-user.dto.js';

const STAFF = STAFF_ROLES as readonly string[];

const userSelect = {
  id: true,
  roleId: true,
  email: true,
  phone: true,
  displayName: true,
  branchId: true,
  isActive: true,
  createdAt: true,
  role: { select: { id: true, name: true } },
  branch: { select: { id: true, name: true } },
} satisfies Prisma.UserSelect;

@Injectable()
export class UsersService {
  constructor(private readonly prisma: PrismaService) {}

  listStaff() {
    return this.prisma.user.findMany({
      where: { role: { name: { in: [...STAFF] } } },
      orderBy: [{ isActive: 'desc' }, { email: 'asc' }],
      select: userSelect,
    });
  }

  staffRoles() {
    return this.prisma.role.findMany({
      where: { name: { in: [...STAFF] } },
      orderBy: { name: 'asc' },
      select: { id: true, name: true },
    });
  }

  async createStaff(dto: CreateStaffUserDto) {
    const role = await this.requireStaffRole(dto.roleId);
    if (role.name !== 'super_admin' && !dto.branchId) {
      throw new BadRequestException('branchId is required for branch staff');
    }
    if (dto.branchId) {
      const branch = await this.prisma.branch.findUnique({ where: { id: dto.branchId } });
      if (!branch) throw new BadRequestException('Unknown branchId');
    }
    const email = dto.email.trim().toLowerCase();
    try {
      return await this.prisma.user.create({
        data: {
          email,
          displayName: dto.displayName.trim(),
          passwordHash: await argon2.hash(dto.password),
          roleId: role.id,
          branchId: dto.branchId ?? null,
          isActive: true,
        },
        select: userSelect,
      });
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') {
        throw new ConflictException('A user with that email already exists');
      }
      throw error;
    }
  }

  async updateRole(userId: string, roleId: string, actor: AuthUser) {
    if (userId === actor.userId) {
      throw new BadRequestException('You cannot change your own role');
    }
    const [user, role] = await Promise.all([
      this.requireStaffUser(userId),
      this.requireStaffRole(roleId),
    ]);

    const updated = await this.prisma.user.update({
      where: { id: user.id },
      data: { roleId: role.id },
      select: userSelect,
    });

    return {
      ...updated,
      previousRoleId: user.roleId,
      previousRole: user.role,
    };
  }

  async setActive(userId: string, active: boolean, actor: AuthUser) {
    if (userId === actor.userId && !active) {
      throw new BadRequestException('You cannot deactivate yourself');
    }
    await this.requireStaffUser(userId);
    return this.prisma.$transaction(async (tx) => {
      if (!active) {
        await tx.refreshToken.updateMany({
          where: { userId, revokedAt: null },
          data: { revokedAt: new Date() },
        });
      }
      return tx.user.update({
        where: { id: userId },
        data: { isActive: active },
        select: userSelect,
      });
    });
  }

  private async requireStaffUser(userId: string) {
    const user = await this.prisma.user.findUnique({ where: { id: userId }, select: userSelect });
    if (!user) throw new NotFoundException();
    if (!STAFF.includes(user.role.name)) {
      throw new BadRequestException('Only staff users are managed here');
    }
    return user;
  }

  private async requireStaffRole(roleId: string) {
    const role = await this.prisma.role.findUnique({
      where: { id: roleId },
      select: { id: true, name: true },
    });
    if (!role) throw new BadRequestException('Unknown roleId');
    if (!STAFF.includes(role.name)) {
      throw new BadRequestException('Pick a staff role');
    }
    return role;
  }
}
