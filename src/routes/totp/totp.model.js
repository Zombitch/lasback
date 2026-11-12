import mongoose from 'mongoose';

const totpSchema = new mongoose.Schema(
  {
    label: {
      type: String,
      default: 'admin',
    },
    secret: {
      type: String,
      required: true,
    },
    // Unix time-step (30s) of the last accepted code. A code at or before
    // this step is a replay and is rejected.
    lastAcceptedStep: { type: Number },
  },
  { timestamps: true },
);

export const Totp = mongoose.model('Totp', totpSchema);
