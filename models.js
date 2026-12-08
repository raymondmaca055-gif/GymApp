const mongoose = require('mongoose');

// 1. MEMBERS COLLECTION ('members')
const memberSchema = new mongoose.Schema({
    name: { type: String, required: true },
    email: { type: String, required: true, unique: true },
    passwordHash: { type: String, required: true },
    role: { type: String, enum: ['member', 'admin'], default: 'member' },
    photoUrl: { type: String, default: '' },
    birthdate: { type: Date },
    heightCm: { type: Number },
    weightKg: { type: Number },
    membershipStart: { type: Date, default: Date.now },
    membershipExpiry: { type: Date },
    isActive: { type: Boolean, default: true },            // NEW
    mustChangePassword: { type: Boolean, default: false }  // NEW
});

// 2. ATTENDANCE COLLECTION ('attendance')
const attendanceSchema = new mongoose.Schema({
    memberId: { type: mongoose.Schema.Types.ObjectId, ref: 'Member', required: true },
    date: { type: String, required: true },          // "YYYY-MM-DD"
    timeIn: { type: Date, default: Date.now },
    timeOut: { type: Date },
    autoClosed: { type: Boolean, default: false },       // closed by the system at closing time
    editedByAdmin: { type: Boolean, default: false },    // an admin corrected it
    editReason: { type: String, default: '' },           // older field: the note below is used now
    note: { type: String, default: '' },                 // free text the admin can add to any visit
    editedAt: { type: Date }
});

// 3. FOOD LOGS COLLECTION ('foodlogs')
const foodLogSchema = new mongoose.Schema({
    memberId: { type: mongoose.Schema.Types.ObjectId, ref: 'Member', required: true },
    date: { type: String, required: true }, // Format: "YYYY-MM-DD"
    foodName: { type: String, required: true },
    calories: { type: Number, required: true }
});

// 4. PRESET FOODS COLLECTION ('foods')
const foodSchema = new mongoose.Schema({
    name: { type: String, required: true },
    caloriesPerServing: { type: Number, required: true }
});

// 5. WORKOUT ROUTINES COLLECTION ('routines')
const routineSchema = new mongoose.Schema({
    // Whose routine this is. One member has up to 7 documents here (one per weekday).
    memberId: { type: mongoose.Schema.Types.ObjectId, ref: 'Member', required: true },
    dayOfWeek: { type: String, required: true,
                 enum: ['Monday','Tuesday','Wednesday','Thursday','Friday','Saturday','Sunday'] },
    title: { type: String, required: true,
             enum: ['Push', 'Pull', 'Legs', 'Whole body', 'Rest'] },
    exercises: [{
        _id: false,
        name: { type: String, required: true, trim: true },
        sets: { type: Number, required: true },
        reps: { type: Number, required: true }
    }]
});

// One document per member per weekday. This is also what makes the "upsert" in server.js safe:
// saving Monday twice for the same member updates one document instead of creating two.
routineSchema.index({ memberId: 1, dayOfWeek: 1 }, { unique: true });

// 6. GYMS COLLECTION ('gyms')
const gymSchema = new mongoose.Schema({
    // Gym Wrath is built for ONE gym: this collection holds ONE document, and the gym's name is not stored
    // anywhere (it is the app's own name). No other collection needs a gymId either.
    // (The old "name" and "qrToken" fields are gone: members show a QR and the admin scans it.)
    openTime: { type: String, default: '06:00' },    // "HH:mm", Philippine time
    closeTime: { type: String, default: '21:00' },   // "HH:mm", open visits are closed at this time
    graceDays: { type: Number, default: 3 }          // days after expiry when a member can still renew
});

// Compile into Models
const Member = mongoose.model('Member', memberSchema);
const Attendance = mongoose.model('Attendance', attendanceSchema);
const FoodLog = mongoose.model('FoodLog', foodLogSchema);
const Food = mongoose.model('Food', foodSchema);
const Routine = mongoose.model('Routine', routineSchema);
const Gym = mongoose.model('Gym', gymSchema);

// 7. BMI LOGS COLLECTION ('bmilogs')
const bmiLogSchema = new mongoose.Schema({
    memberId: { type: mongoose.Schema.Types.ObjectId, ref: 'Member', required: true, index: true },
    date: { type: String, required: true, index: true }, // "YYYY-MM-DD"
    heightCm: { type: Number, required: true },
    weightKg: { type: Number, required: true },
    bmi: { type: Number, required: true },
    category: { type: String, required: true } // Under, Normal, Over, Obese
}, { timestamps: true });

const BmiLog = mongoose.models.BmiLog || mongoose.model('BmiLog', bmiLogSchema);

// Export all 6 models so script.js can use them
module.exports = { Member, Attendance, FoodLog, Food, Routine, Gym, BmiLog };