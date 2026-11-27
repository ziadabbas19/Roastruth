exports.sendMessage = async (req, res) => {
    const delivered = await req.app.locals.messaging.deliverMessage(
        req.params.linkId, req.body.content
    );
    if (!delivered) return res.status(404).json({ error: 'User not found.' });
    return res.status(201).json({ message: 'Message sent anonymously' });
};
