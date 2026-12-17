import mongoose from "mongoose";
import bcrypt from "bcrypt";

const UserSchema = new mongoose.Schema(
  {
    // Optional during registration. User can update it later.
    name: {
      type: String,
      trim: true,
      default: "",
    },

    email: {
      type: String,
      required: [true, "Email is required"],
      unique: true,
      trim: true,
      lowercase: true,
    },

    // Optional during registration.
    mobile: {
      type: String,
      trim: true,
      default: "",
    },

    // Optional during registration. User can set it later.
    // sparse:true allows multiple users with no username.
    username: {
      type: String,
      unique: true,
      sparse: true,
      trim: true,
      lowercase: true,
    },

    profilePicture: {
      type: String,
      default: "",
    },

    // "" for accounts that never said. Picks the avatar collection and the
    // default avatar shown when none is chosen (see utils/avatars.js).
    gender: {
      type: String,
      enum: ["", "male", "female", "unspecified"],
      default: "",
    },

    // Illustrated avatar id (utils/avatars.js). An uploaded profilePicture,
    // when set, is shown instead.
    avatar: {
      type: String,
      default: "",
    },

    address: {
      type: String,
      default: "",
    },

    country: {
      type: String,
      default: "",
    },

    city: {
      type: String,
      default: "",
    },

    password: {
      type: String,
      required: [true, "Password is required"],
    },

    role: {
      type: String,
      enum: ["student", "instructor", "admin"],
      default: "student",
    },

    isActive: {
      type: Boolean,
      default: true,
    },

    // What the student chose in Profile → Notification Settings.
    notificationPrefs: {
      // In-app exam alert notifications (source "exam_alert").
      examAlerts: { type: Boolean, default: true },
    },

    lastLogin: {
      type: Date,
    },

    // Current-affairs reading streak (see currentAffairsController.js
    // recordCurrentAffairsView / getCurrentAffairsStreak). `lastActiveDate`
    // is date-only, always normalized to midnight UTC — same convention the
    // scrapers use for CurrentAffairs.date.
    currentStreak: {
      type: Number,
      default: 0,
    },

    longestStreak: {
      type: Number,
      default: 0,
    },

    lastActiveDate: {
      type: Date,
      default: null,
    },

    // Password reset fields (OTP-based).
    // Stores the hashed OTP only, never the raw code.
    resetPasswordOtp: {
      type: String,
      select: false,
    },

    resetPasswordOtpExpires: {
      type: Date,
      select: false,
    },

    // Wrong-OTP guesses since the last OTP was issued. Reset to 0 whenever
    // a fresh OTP is generated. Caps brute-forcing a 6-digit code.
    resetPasswordOtpAttempts: {
      type: Number,
      select: false,
      default: 0,
    },
  },
  {
    timestamps: true,
  }
);

// Automatically hash password before saving
UserSchema.pre("save", async function () {
  if (!this.isModified("password")) return;
  // Sign-up by email code stores the bcrypt hash while the code is pending
  // and hands it over already hashed (see controllers/signupOtpController.js).
  if (this.$locals.passwordIsHashed) return;

  const salt = await bcrypt.genSalt(10);
  this.password = await bcrypt.hash(this.password, salt);
});

// Compare entered password with hashed password
UserSchema.methods.comparePassword = async function (enteredPassword) {
  return await bcrypt.compare(enteredPassword, this.password);
};

const User = mongoose.model("User", UserSchema);

export default User;