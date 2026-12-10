import {
  BadRequestException,
  Body,
  Controller,
  Delete,
  Get,
  Param,
  Post,
  UploadedFile,
  UseGuards,
  UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { JwtAuthGuard } from '../common/guards/jwt-auth.guard';
import { CurrentUser } from '../common/decorators/current-user.decorator';
import { RequestUser } from '../common/types/authenticated-request';
import { ProfilesService } from './profiles.service';
import { UpdateBioDto } from './dto/update-bio.dto';
import { UpdateCityDto } from './dto/update-city.dto';
import { UpdateDisplayNameDto } from './dto/update-display-name.dto';

const MAX_UPLOAD_BYTES = 8 * 1024 * 1024; // pre-compression ceiling; ImageCompressionService brings it down further

@Controller('profiles')
@UseGuards(JwtAuthGuard)
export class ProfilesController {
  constructor(private readonly profilesService: ProfilesService) {}

  @Get('me')
  getMyProfile(@CurrentUser() user: RequestUser) {
    return this.profilesService.findByUserId(user.id);
  }

  @Get('me/readiness')
  getMatchingReadiness(@CurrentUser() user: RequestUser) {
    return this.profilesService.getMatchingReadiness(user.id);
  }

  @Get(':userId')
  getProfile(@CurrentUser() viewer: RequestUser, @Param('userId') userId: string) {
    return this.profilesService.getProfileSummaryForViewer(viewer.id, userId);
  }

  @Post('me/bio')
  updateBio(@CurrentUser() user: RequestUser, @Body() dto: UpdateBioDto) {
    return this.profilesService.updateBio(user.id, dto.bio);
  }

  @Post('me/display-name')
  updateDisplayName(@CurrentUser() user: RequestUser, @Body() dto: UpdateDisplayNameDto) {
    return this.profilesService.updateDisplayName(user.id, dto.displayName);
  }

  @Post('me/city')
  updateCity(@CurrentUser() user: RequestUser, @Body() dto: UpdateCityDto) {
    return this.profilesService.updateCity(user.id, dto.city);
  }

  @Post('me/photos')
  @UseInterceptors(FileInterceptor('photo', { limits: { fileSize: MAX_UPLOAD_BYTES } }))
  addPhoto(@CurrentUser() user: RequestUser, @UploadedFile() file?: Express.Multer.File) {
    if (!file) {
      throw new BadRequestException('photo file is required');
    }
    return this.profilesService.addPhoto(user.id, file.buffer);
  }

  @Delete('me/photos/:photoId')
  removePhoto(@CurrentUser() user: RequestUser, @Param('photoId') photoId: string) {
    return this.profilesService.removePhoto(user.id, photoId);
  }

  @Post('me/verification')
  @UseInterceptors(FileInterceptor('document', { limits: { fileSize: MAX_UPLOAD_BYTES } }))
  submitVerification(@CurrentUser() user: RequestUser, @UploadedFile() file?: Express.Multer.File) {
    if (!file) {
      throw new BadRequestException('document file is required');
    }
    return this.profilesService.submitVerificationDocument(user.id, file.buffer, file.mimetype);
  }
}
