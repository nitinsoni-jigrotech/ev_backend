const fs = require('fs');
const file = 'apps/Server/src/stationOwner/routes.ts';
let content = fs.readFileSync(file, 'utf8');

content = content.replace(
<<<<<<< HEAD
        userId: String(ownerId),
        subject: String(subject || 'Support Request'),
        category: data.category ? String(data.category) : 'Other',
=======
        userId: ownerId,
        category: data.category,
>>>>>>> origin/main,
        userId: String(ownerId),
        subject: String(subject || 'Support Request'),
        category: data.category ? String(data.category) : 'Other',
);

content = content.replace(
<<<<<<< HEAD
      if (!newPassword) {
        return reply.code(400).send({ message: 'New password is required.' });
=======
      const hashedCurrent = hashPassword(currentPassword);
      
      let isValid = user.password === hashedCurrent || user.password === currentPassword;

      if (!isValid) {
        try {
          if (await bcrypt.compare(currentPassword, user.password)) {
            isValid = true;
          }
        } catch (e) {
          server.log.error("Bcrypt compare error:", e);
        }
>>>>>>> origin/main,
      if (!newPassword) {
        return reply.code(400).send({ message: 'New password is required.' });
      }

      const hashedCurrent = hashPassword(currentPassword);
      
      let isValid = user.password === hashedCurrent || user.password === currentPassword;

      if (!isValid) {
        try {
          if (await bcrypt.compare(currentPassword, user.password)) {
            isValid = true;
          }
        } catch (e) {
          server.log.error("Bcrypt compare error:", e);
        }

);

fs.writeFileSync(file, content, 'utf8');
