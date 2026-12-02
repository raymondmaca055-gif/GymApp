require('dotenv').config();
const path = require('path');
const express = require('express');
const mongoose = require('mongoose');
const bcrypt = require('bcrypt'); // If bcrypt will not install on a teammate's PC, use 'bcryptjs' instead (same functions)
const jwt = require('jsonwebtoken');
const QRcode = require('qrcode');
const crypto = require('crypto');


// Import your Member model from models.js
const { Member, Attendance, Gym } = require('./models');

// FIXED: stop right away if a needed secret is missing.
// Without JWT_SECRET, every login would fail with a confusing server error.
for (const name of ['MONGO_URI', 'JWT_SECRET']) {
    if (!process.env[name]) {
        console.error(`❌ Missing ${name} in your .env file.`);
        process.exit(1);
    }
}

const app = express();

app.use(express.json());
app.use((req, res, next) => {
    const p = req.path.toLowerCase();
    const blocked = ['/server.js', '/models.js', '/package.json', '/package-lock.json', '/readme.md'];
    if (blocked.includes(p) || p.startsWith('/node_modules')) return res.status(404).end();
    next();
});
app.use(express.static(__dirname));
console.log("Serving files from:", __dirname);

app.get('/', (req, res) => {
    res.sendFile(path.join(__dirname, 'index.html'));
});

app.get('/index.html', (req, res) => {
    res.sendFile(path.join(__dirname, 'index.html'));
});

// FIXED: one helper, so emails are cleaned the same way everywhere
function cleanEmail(value) {
    return typeof value === 'string' ? value.trim().toLowerCase() : '';
}

// ==========================================
// TEST ROUTE: proves the browser can reach the server
// ==========================================
app.get('/api/ping', (req, res) => {
    res.json({ message: 'Server is alive.' });
});

// ==========================================
// ROUTE 1: DEV-ONLY REGISTER (for making test accounts on your own computer)
// ==========================================
// FIXED: this route only exists when ALLOW_DEV_REGISTER=true is in your .env,
// and it NEVER accepts a role from the request. Everyone it creates is a "member".
// To make an admin: create the account here, then change its role to "admin"
// by hand in Atlas (Browse Collections > members > edit the document).
// Turn it off (remove the line from .env) before you deploy.
if (process.env.ALLOW_DEV_REGISTER === 'true') {
    app.post('/api/register', async (req, res) => {
        try {
            const body = req.body || {};
            const name = typeof body.name === 'string' ? body.name.trim() : '';
            const email = cleanEmail(body.email);
            const password = body.password;

            // FIXED: check the inputs exist before using them
            if (!name || !email || typeof password !== 'string' || password.length < 8) {
                return res.status(400).json({
                    message: 'Name, email and a password of at least 8 characters are required.'
                });
            }

            // 1. Check if email already exists
            const existingUser = await Member.findOne({ email });
            if (existingUser) {
                return res.status(400).json({ message: 'Email is already registered.' });
            }

            // 2. Scramble the password before saving
            const passwordHash = await bcrypt.hash(password, 10);

            // 3. Create and save the new user (always a member)
            const newMember = await Member.create({
                name,
                email,
                passwordHash,
                role: 'member'
            });

            res.status(201).json({ message: 'Registration successful!', memberId: newMember._id });
        } catch (error) {
            // FIXED: details go to YOUR terminal, not to the browser
            console.error('Register error:', error);
            res.status(500).json({ message: 'Server error during registration.' });
        }
    });

    console.log('⚠️  Dev register route is ON (ALLOW_DEV_REGISTER=true). Turn it off before deploying.');
}

// ==========================================
// ROUTE 2: LOGIN EXISTING USER
// ==========================================
app.post('/api/login', async (req, res) => {
    try {
        console.log("LOGIN ATTEMPT:", req.body);
        const body = req.body || {};
        const email = cleanEmail(body.email);
        const password = body.password;

        // FIXED: check the inputs exist (bcrypt.compare crashes on a missing password)
        if (!email || typeof password !== 'string' || !password) {
            return res.status(400).json({ message: 'Please enter your email and password.' });
        }

        // Same message for every failure, so nobody can learn which emails exist
        const fail = () => res.status(401).json({ message: 'Invalid email or password.' });

        // 1. Find the user by email
        const user = await Member.findOne({ email });
        console.log("Looking for:", email);

if (!user) {
    console.log("Result: no account found with that email");
} else if (user.isActive === false) {
    console.log("Result:", user.email, "is DEACTIVATED, login will be rejected");
} else {
    console.log("Result:", user.email, "is ACTIVE");
}
        // FIXED: deactivated accounts cannot log in
        // (=== false, so old documents without the isActive field still work)
        if (!user || user.isActive === false) {
            return fail();
        }

        // 2. Compare typed password with the scrambled password in MongoDB
        const isMatch = await bcrypt.compare(password, user.passwordHash);
        if (!isMatch) {
            return fail();
        }

        // 3. Create a secure login token (it carries the id and the role)
        const token = jwt.sign(
            { id: user._id, role: user.role },
            process.env.JWT_SECRET,
            { expiresIn: '1d' }
        );

        // 4. Send token and user role back to the frontend
       res.json({
            success: true,
            message: 'Login successful!',
            token,
            role: user.role,
            name: user.name,
            mustChangePassword: user.mustChangePassword === true
        });
    } catch (error) {
        console.error('Login error:', error);
        res.status(500).json({ message: 'Server error during login.' });
    }
});
function todayManila() {
    return new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Manila' }); // "2026-11-29"
}

function addDays(dateText, days) {
    const d = new Date(dateText + 'T00:00:00Z');
    d.setUTCDate(d.getUTCDate() + days);
    return d.toISOString().slice(0, 10);
}

async function authRequired(req, res, next) {
    try {
        const header = req.headers.authorization || '';
        const token = header.startsWith('Bearer ') ? header.slice(7) : '';
        if (!token) return res.status(401).json({ message: 'Please log in.' });

        let payload;
        try {
            payload = jwt.verify(token, process.env.JWT_SECRET);
        } catch {
            return res.status(401).json({ message: 'Session expired. Please log in again.' });
        }

        const user = await Member.findById(payload.id);   // role is read fresh from the database
        if (!user || user.isActive === false) {
            return res.status(401).json({ message: 'Account not available.' });
        }
        req.user = user;
        next();
    } catch (error) {
        console.error('Auth error:', error);
        res.status(500).json({ message: 'Server error.' });
    }
}

function adminOnly(req, res, next) {
    if (req.user.role !== 'admin') return res.status(403).json({ message: 'Admins only.' });
    next();
}
// =====================================================================
// MEMBER MANAGEMENT: paste ALL of this into server.js
//   WHERE: right after the /api/admin/dashboard route, before "const PORT = ..."
//   NEEDS: authRequired, adminOnly, todayManila (already in your server.js)
//   (No consent handling here: the consent checkbox was removed from the form.)
// =====================================================================

const GRACE_DAYS = 3;   // days after expiry when a member can still renew (later: from the Settings page)

// A Date from the database -> "YYYY-MM-DD" in Philippine time ('' if empty).
function dateText(d) {
    return d ? new Date(d).toLocaleDateString('en-CA', { timeZone: 'Asia/Manila' }) : '';
}

// "YYYY-MM-DD" text -> Date at 00:00 UTC, or null if it is not a real date.
// (The round trip catches fake dates such as 2026-02-31.)
function parseDateOnly(text) {
    if (typeof text !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(text)) return null;
    const d = new Date(text + 'T00:00:00Z');
    if (Number.isNaN(d.getTime()) || d.toISOString().slice(0, 10) !== text) return null;
    return d;
}

// Whole days from one "YYYY-MM-DD" to another.
function daysBetween(fromText, toText) {
    return Math.round((Date.parse(toText + 'T00:00:00Z') - Date.parse(fromText + 'T00:00:00Z')) / 86400000);
}

// Add months to a "YYYY-MM-DD" text. Jan 31 + 1 month = Feb 28 (or 29), not March 3.
function addMonths(text, months) {
    const [y, m, d] = text.split('-').map(Number);
    const lastDay = new Date(Date.UTC(y, m + months, 0)).getUTCDate();   // last day of the target month
    return new Date(Date.UTC(y, m - 1 + months, Math.min(d, lastDay))).toISOString().slice(0, 10);
}

// Membership status is CALCULATED every time, never stored.
function membershipStatus(member) {
    if (member.isActive === false) return { status: 'deactivated', graceDaysLeft: null };

    const expiry = dateText(member.membershipExpiry);
    if (!expiry) return { status: 'expired', graceDaysLeft: null };

    const today = todayManila();
    if (today <= expiry) return { status: 'active', graceDaysLeft: null };   // "YYYY-MM-DD" text compares correctly

    const daysSinceExpiry = daysBetween(expiry, today);
    if (daysSinceExpiry <= GRACE_DAYS) {
        return { status: 'grace', graceDaysLeft: GRACE_DAYS - daysSinceExpiry };
    }
    return { status: 'expired', graceDaysLeft: null };
}

// What the browser is allowed to see about a member (never passwordHash).
function memberToJson(m) {
    const { status, graceDaysLeft } = membershipStatus(m);
    return {
        id: m._id,
        name: m.name,
        email: m.email,
        birthdate: dateText(m.birthdate),
        heightCm: m.heightCm ?? '',
        membershipStart: dateText(m.membershipStart),
        membershipExpiry: dateText(m.membershipExpiry),
        isActive: m.isActive !== false,
        status,
        graceDaysLeft
    };
}

// The browser form also checks things, but anyone can send a request without the form,
// so the server must check everything again.
function validateMemberBody(body) {
    const name = typeof body.name === 'string' ? body.name.trim() : '';
    const email = cleanEmail(body.email);
    if (!name) return { error: 'Name is required.' };
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return { error: 'Enter a valid email address.' };

    const membershipStart = parseDateOnly(body.membershipStart);
    const membershipExpiry = parseDateOnly(body.membershipExpiry);
    if (!membershipStart || !membershipExpiry) return { error: 'Start date and expiry date are required.' };
    if (membershipExpiry < membershipStart) return { error: 'Expiry date cannot be before the start date.' };

    let birthdate;                                   // optional
    if (body.birthdate) {
        birthdate = parseDateOnly(body.birthdate);
        if (!birthdate || dateText(birthdate) > todayManila()) return { error: 'Enter a valid birthdate.' };
    }

    let heightCm;                                    // optional
    if (body.heightCm !== undefined && body.heightCm !== '') {
        heightCm = Number(body.heightCm);
        if (!Number.isFinite(heightCm) || heightCm < 50 || heightCm > 250) {
            return { error: 'Height must be between 50 and 250 cm.' };
        }
    }

    return { data: { name, email, membershipStart, membershipExpiry, birthdate, heightCm } };
}

function validPassword(value) {
    return typeof value === 'string' && value.length >= 8 && value.length <= 72;   // bcrypt ignores anything past 72
}

// ---------- LIST + SEARCH + STATUS FILTER ----------
// GET /api/admin/members?search=juan&status=grace
app.get('/api/admin/members', authRequired, adminOnly, async (req, res) => {
    try {
        const filter = { role: 'member' };           // admin accounts are not managed on this page

        const search = typeof req.query.search === 'string' ? req.query.search.trim() : '';
        if (search) {
            const safe = search.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');   // treat typed characters as plain text
            filter.$or = [{ name: new RegExp(safe, 'i') }, { email: new RegExp(safe, 'i') }];
        }

        const members = await Member.find(filter).select('-passwordHash').sort({ name: 1 });
        let list = members.map(memberToJson);

        // Status is calculated, not stored, so the database cannot filter by it: we filter here.
        const wanted = req.query.status;
        if (['active', 'grace', 'expired', 'deactivated'].includes(wanted)) {
            list = list.filter(m => m.status === wanted);
        }

        res.json({ members: list });
    } catch (error) {
        console.error('List members error:', error);
        res.status(500).json({ message: 'Server error loading members.' });
    }
});

// ---------- CREATE ----------
app.post('/api/admin/members', authRequired, adminOnly, async (req, res) => {
    try {
        const body = req.body || {};
        const { error, data } = validateMemberBody(body);
        if (error) return res.status(400).json({ message: error });

        if (!validPassword(body.password)) {
            return res.status(400).json({ message: 'Temporary password must be 8 to 72 characters.' });
        }
        if (await Member.findOne({ email: data.email })) {
            return res.status(400).json({ message: 'Email is already registered.' });
        }

        const passwordHash = await bcrypt.hash(body.password, 10);
        const member = await Member.create({
            ...data,
            passwordHash,
            role: 'member',               // always a member, never taken from the browser
            isActive: true,
            mustChangePassword: true      // they must choose their own password at first login
        });

        res.status(201).json({ message: 'Member added.', member: memberToJson(member) });
    } catch (error) {
        if (error.code === 11000) return res.status(400).json({ message: 'Email is already registered.' });
        console.error('Create member error:', error);
        res.status(500).json({ message: 'Server error creating the member.' });
    }
});

// ---------- EDIT (a blank password means "keep the current one") ----------
app.put('/api/admin/members/:id', authRequired, adminOnly, async (req, res) => {
    try {
        if (!mongoose.isValidObjectId(req.params.id)) return res.status(400).json({ message: 'Invalid member id.' });

        const member = await Member.findOne({ _id: req.params.id, role: 'member' });
        if (!member) return res.status(404).json({ message: 'Member not found.' });

        const body = req.body || {};
        const { error, data } = validateMemberBody(body);
        if (error) return res.status(400).json({ message: error });

        if (data.email !== member.email && await Member.findOne({ email: data.email })) {
            return res.status(400).json({ message: 'Email is already registered.' });
        }

        member.name = data.name;
        member.email = data.email;
        member.birthdate = data.birthdate;
        member.heightCm = data.heightCm;
        member.membershipStart = data.membershipStart;
        member.membershipExpiry = data.membershipExpiry;

        if (body.password) {
            if (!validPassword(body.password)) {
                return res.status(400).json({ message: 'Temporary password must be 8 to 72 characters.' });
            }
            member.passwordHash = await bcrypt.hash(body.password, 10);
            member.mustChangePassword = true;
        }

        await member.save();
        res.json({ message: 'Member updated.', member: memberToJson(member) });
    } catch (error) {
        if (error.code === 11000) return res.status(400).json({ message: 'Email is already registered.' });
        console.error('Edit member error:', error);
        res.status(500).json({ message: 'Server error updating the member.' });
    }
});

// ---------- RENEW ----------
// Still active: extend from the current expiry date so no paid days are lost.
// Already expired (or in grace): count from today.
app.post('/api/admin/members/:id/renew', authRequired, adminOnly, async (req, res) => {
    try {
        if (!mongoose.isValidObjectId(req.params.id)) return res.status(400).json({ message: 'Invalid member id.' });

        const member = await Member.findOne({ _id: req.params.id, role: 'member' });
        if (!member) return res.status(404).json({ message: 'Member not found.' });

        const raw = (req.body || {}).months;
        const months = raw === undefined ? 1 : Number(raw);
        if (!Number.isInteger(months) || months < 1 || months > 24) {
            return res.status(400).json({ message: 'Months must be a whole number from 1 to 24.' });
        }

        const today = todayManila();
        const currentExpiry = dateText(member.membershipExpiry);
        const base = currentExpiry && currentExpiry >= today ? currentExpiry : today;

        member.membershipExpiry = parseDateOnly(addMonths(base, months));
        await member.save();

        res.json({ message: 'Membership renewed.', member: memberToJson(member) });
    } catch (error) {
        console.error('Renew error:', error);
        res.status(500).json({ message: 'Server error renewing the membership.' });
    }
});

// ---------- DEACTIVATE / ACTIVATE (members are never deleted) ----------
app.put('/api/admin/members/:id/active', authRequired, adminOnly, async (req, res) => {
    try {
        if (!mongoose.isValidObjectId(req.params.id)) return res.status(400).json({ message: 'Invalid member id.' });
        if (typeof (req.body || {}).isActive !== 'boolean') {
            return res.status(400).json({ message: 'isActive must be true or false.' });
        }

        const member = await Member.findOne({ _id: req.params.id, role: 'member' });
        if (!member) return res.status(404).json({ message: 'Member not found.' });

        member.isActive = req.body.isActive;
        await member.save();

        res.json({ message: member.isActive ? 'Member activated.' : 'Member deactivated.', member: memberToJson(member) });
    } catch (error) {
        console.error('Toggle active error:', error);
        res.status(500).json({ message: 'Server error.' });
    }
});

app.get('/api/admin/dashboard', authRequired, adminOnly, async (req, res) => {
    try {
        const today = todayManila();
        const rangeStart = new Date(today + 'T00:00:00+08:00');
        const rangeEnd = new Date(addDays(today, 7) + 'T23:59:59.999+08:00');

        const expiringFilter = {
            role: 'member',
            isActive: { $ne: false },
            membershipExpiry: { $gte: rangeStart, $lte: rangeEnd }
        };

        const [insideNow, visitsToday, expiringCount, expiringMembers, visits] = await Promise.all([
            Attendance.countDocuments({ date: today, timeOut: null }),
            Attendance.countDocuments({ date: today }),
            Member.countDocuments(expiringFilter),
            Member.find(expiringFilter).select('name membershipExpiry').sort({ membershipExpiry: 1 }).limit(10),
            Attendance.find({ date: today }).populate('memberId', 'name').sort({ timeIn: -1 })
        ]);

        res.json({
            insideNow,
            visitsToday,
            expiringCount,
            expiringSoon: expiringMembers.map(m => ({ id: m._id, name: m.name, expiry: m.membershipExpiry })),
            todaysAttendance: visits.map(v => ({
                id: v._id,
                name: v.memberId ? v.memberId.name : '(unknown member)',
                timeIn: v.timeIn,
                timeOut: v.timeOut || null
            }))
        });
    } catch (error) {
        console.error('Dashboard error:', error);
        res.status(500).json({ message: 'Server error loading the dashboard.' });
    }
});
// FIXED: connect to the database first, and only then start listening
const PORT = process.env.PORT || 3000;

mongoose.connect(process.env.MONGO_URI)
    .then(() => {
        console.log('✅ Connected to MongoDB Atlas!');
        app.listen(PORT, () => {
            console.log(`🚀 Server is running on http://localhost:${PORT}`);
        });
    })
    .catch(err => {
        console.error('❌ Database connection error:', err.message);
        process.exit(1);
    });

    // SERVER: MEMBER SCAN ROUTES

    const COOLDOWN_MINUTES = 1;   // a member cannot scan again within this many minutes    

    function addDaysYmd (ymd, days) {
        const d = new Date(ymd + 'T00:00:00Z');
        d.setUTCDate(d.getUTCDate() + days);
        return d.toISOString().slice(0, 10);
    }

    function membershiptStatus(expiryValue, today, graceDays = 3) {
        const expiry = toYmd(expiryValue);
        if (!expiry) return { status: 'expired', graceDaysLeft: null };
        if (today <= expiry) return { status: 'active', graceDaysLeft: null };
        
        const graceEnd = addDaysYmd(expiry, graceDays);
        if (today <= graceEnd) return { status: 'grace', expiry, graceEnd };
    return { status: 'expired', expiry, graceEnd };
    }

    async function closedOldVisits(today,gym, memberId) {
        const filter = {date: {$lt: today}, timeOut: null};
        if (memberId) filter.memberId = memberId;

        const openVisits = await Attendance.find(filter);
         const closeTime = (gym && gym.closeTime) || '21:00';

         for (const visit of openVisits) {
            let closeAt = newDate(`${visit.date}T${closeTime}:00+08:00`);
            if (closeAt < visit.timeIn) closeAt = visit.timeIn;
            visit.timeOut = closeAt;
            visit.autoClosed = true;
            await visit.save();
         }
    }


    // ROUTE: MEMBER SCANS PRINTED GYM QR (TIME IN / TIME OUT)

app.post('/api/attendance/scan', authRequired, async (req, res) => {
    try {
        const { qrCode } = req.body;

        // INSERTED: LOAD THE GYM (QR TOKEN AND SETTINGS) FROM THE DATABASE
        const gym = await Gym.findOne();

        //1. Check if they scanned Official GYM QR
        
        if (!gym || typeof qrCode !== 'string' || qrCode !== gym.qrToken) {
            return res.status(400).json({message: 'Invalid QR code.'});
        }

        
       
        const member = await Member.findById(req.user.id || req.user._id);
        if (!member || member.role !== 'member' || member.isActive === false) {
            return res.status(403).json({ message: 'This account cannot use the gym scan.' });
        }

        const today = todayManila();
        const now = new Date();
        const cooldownMs = COOLDOWN_MINUTES * 60 * 1000;

        //: CLOSE OLD OPEN VISITS (before looking at today's session)
        await closeOldVisits(today, gym, member._id);

        //2. Check if the member has an active session today
        const activeSession = await Attendance.findOne({
            memberId: member._id,
            date: today,
            timeOut: null
        });

        if (activeSession) {
            // Prevent double scan within cooldown period
            const elapsed = now - new Date(activeSession.timeIn);
            if (elapsed < cooldownMs) {
                const waitMins = Math.ceil((cooldownMs - elapsed) / 60000);
                return res.status(429).json({
                    message: `Please wait ${waitMins} more minute(s) before scanning again.`
                });
            }
            // Valid second scan to time out
            // (time out is allowed even if the membership expired meanwhile)
            activeSession.timeOut = now;
            await activeSession.save();
            return res.json({
                action: 'timeOut',
                message: `Goodbye, ${member.name}! You have successfully timed out.`,
                date: today,
                timeOut: activeSession.timeOut      // CHANGED: was "timeout", now matches the model name
            });
        } else {
            // Prevent immediate re-entry Time In right after Time Out
            const lastSession = await Attendance.findOne({
                memberId: member._id,
                date: today,
                timeOut: { $ne: null }
            }).sort({ timeIn: -1 });

            if (lastSession) {
                const elapsedSinceOut = now - new Date(lastSession.timeOut);
                if (elapsedSinceOut < cooldownMs) {
                    const waitMins = Math.ceil((cooldownMs - elapsedSinceOut) / 60000);
                    return res.status(429).json({
                        message: `Please wait ${waitMins} more minute(s) before scanning again.`
                    });
                }
            }

            // INSERTED: CHECK MEMBERSHIP (TIME IN ONLY)
            const membership = membershipStatus(member.membershipExpiry, today, gym.graceDays ?? 3);
            if (membership.status === 'expired') {
                return res.status(403).json({
                    message: 'Your membership has expired. Please see the front desk.'
                });
            }

            // Valid first scan -> TIME IN
            const newVisit = await Attendance.create({
                memberId: member._id,
                date: today,
                timeIn: now,
                timeOut: null
            });

            const reply = {
                action: 'timeIn',
                message: `Welcome, ${member.name}! You have successfully timed in.`,
                date: today,
                timeIn: newVisit.timeIn             // CHANGED: was "timein", now matches the model name
            };

            // INSERTED: GRACE PERIOD WARNING (the scan still works)
            if (membership.status === 'grace') {
                reply.warning = `Your membership expired on ${membership.expiry}. Please renew by ${membership.graceEnd}.`;
            }

            return res.status(201).json(reply);
        }

    } catch (error) {
        console.error('Attendance scan error:', error);
        res.status(500).json({ message: 'Server error recording attendance.' });
    }
});

function requiredRole(role) {
    return (req, res, next) => {
        try{
            const header = req.headers.authorization || '';
            const token = header.replace('Bearer ', '');
            const payload = jwt.verify(token, process.env.JWT_SECRET);

            if (role && payload.role !== role) {
                return res.status(403).json({ message: 'Forbidden: Not Allowed.' });
        }
            req.user = payload;
            next();
        } catch (error) {
            res.status(401).json({ message: 'Please Login Again.' });
        }
    };
}

function newQrToken(){
    return crypto.randomBytes(16).toString('hex');  

}

async function getOrCreateGym() {
    let gym = await Gym.findOne();
    if (!gym) {
        gym = await Gym.create({name: 'Gym Wrath', qrToken: newQrtoken()});
    }
    return gym;
}

async function buildQrReply(gym, req) {
    const baseUrl = process.env.PUBLIC_URL || `${req.protocol}://${req.get('host')}`;
    const scanUrl = `${baseUrl}/scan.html?token=${gym.qrToken}`;
    const qrImage = await QRCode.toDataURL(scanUrl, { width: 300, margin: 2 });
    return{gymName: gym.name, scanUrl, qrImage};

}


// ROUTE: ADMIN SHOWS THE CURRENT GYM QR

/*app.get('/api/admin/qr', requireRole('admin'), async (req, res) => {
    try {
        const gym = await getOrCreateGym();
        res.json(await buildQrReply(gym, req));
    } catch (error) {
        console.error('QR QR error:', error);
        res.status(500).json({ message: 'Server error generating QR code.' });
    }
    });

// ROUTE: ADMIN GENERATES A NEW QR (the old printed code stops working)

app.post('/api/admin/qr/regenerate', requireRole('admin'), async (req, res) => {
    try{
        const gym = await getOrCreateGym();
        gym.qrToken = newQrToken();
        await gym.save();
        res.json(await buildQrReply(gym, req));
    } catch (error) {
        console.error('QR regenerate error:', error);
        res.status(500).json({ message: 'Server error regenerating QR code.' });
    }
    });
*/