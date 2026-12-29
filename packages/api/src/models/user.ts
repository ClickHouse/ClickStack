import {
  ONBOARDING_TASK_IDS,
  type OnboardingData,
  type OrgApiKeySurface,
  OrgApiKeySurfaceSchema,
} from '@hyperdx/common-utils/dist/types';
import mongoose, { Schema } from 'mongoose';
import passportLocalMongoose from 'passport-local-mongoose';
import { v4 as uuidv4 } from 'uuid';

type ObjectId = mongoose.Types.ObjectId;

export interface IUser {
  _id: ObjectId;
  accessKey: string;
  createdAt: Date;
  email: string;
  name: string;
  // Optional for docs predating this field; the `me` route defaults it.
  onboardingData?: OnboardingData;
  // A service account: no sign-in, not listed as a team member.
  isVirtual: boolean;
  // Set only on virtual users backing an org API key, whose accessKey holds the
  // key's SHA-256. createdBy is what marks a virtual user as one.
  expiresAt?: Date | null;
  lastUsedAt?: Date | null;
  revokedAt?: Date | null;
  createdBy?: ObjectId;
  // Only meaningful on an org-key virtual user (isVirtual with createdBy);
  // requireOrgKeySurface ignores it everywhere else. Absent means every
  // surface; a list means only those surfaces.
  allowedSurfaces?: OrgApiKeySurface[];
  team: ObjectId;
}

export type UserDocument = mongoose.HydratedDocument<IUser>;

// Added by the passport-local-mongoose plugin.
interface UserModel extends mongoose.Model<IUser> {
  authenticate(): (
    username: string,
    password: string,
  ) => Promise<{ user: UserDocument | false; error?: Error }>;
  findByUsername(username: string): mongoose.Query<UserDocument | null, IUser>;
  register(user: UserDocument, password: string): Promise<UserDocument>;
}

const UserSchema = new Schema(
  {
    name: String,
    email: {
      type: String,
      required: true,
    },
    team: { type: mongoose.Schema.Types.ObjectId, ref: 'Team' },
    accessKey: {
      type: String,
      default: function genUUID() {
        return uuidv4();
      },
    },
    isVirtual: {
      type: Boolean,
      default: false,
    },
    expiresAt: Date,
    lastUsedAt: Date,
    revokedAt: Date,
    createdBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
    // Org API keys only; see requireOrgKeySurface. Mongoose defaults array
    // paths to [], which would read as "no surfaces", so default: undefined
    // keeps an unrestricted key indistinguishable from one created before this
    // field existed.
    allowedSurfaces: {
      type: [{ type: String, enum: OrgApiKeySurfaceSchema.options }],
      default: undefined,
    },
    onboardingData: {
      type: new Schema<OnboardingData>(
        {
          completedTasks: {
            type: [String],
            enum: ONBOARDING_TASK_IDS,
            default: [],
          },
          isDismissed: { type: Boolean, default: false },
        },
        { _id: false },
      ),
      default: () => ({ completedTasks: [], isDismissed: false }),
    },
  },
  {
    timestamps: true,
  },
);

UserSchema.virtual('hasPasswordAuth').get(function (this: IUser) {
  return true;
});

UserSchema.plugin(passportLocalMongoose, {
  usernameField: 'email',
  usernameLowerCase: true,
  usernameCaseInsensitive: true,
});

UserSchema.index({ email: 1 }, { unique: true });
UserSchema.index({ accessKey: 1 }, { unique: true });

export default mongoose.model<IUser, UserModel>('User', UserSchema);
