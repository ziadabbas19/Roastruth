exports.createUser = async (req, res) => {
    const linkId = await req.app.locals.messaging.createUser(req.body.username);
    res.status(201).json({ message: 'User created', link: `/send/${linkId}` });
};
